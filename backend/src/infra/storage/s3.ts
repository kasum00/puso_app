import { createHash, createHmac } from 'node:crypto'

/**
 * Minimal S3-compatible client (SigV4, path-style) for MinIO in development and any S3-compatible service later.
 *
 * Why not the AWS SDK: this phase needs five operations (presign PUT/GET, HEAD, GET, PUT, DELETE, bucket create). A hand-written
 * signer is ~100 lines, adds no dependency (every transitive package would be part of the production audit and the image), and is
 * verified against a real MinIO by the integration tests. Keys are ALWAYS server-generated (`quarantine/<uuid>`, `clean/<uuid>`)
 * and are validated here again, so a caller can never traverse out of the bucket or address another key by crafting one.
 */
export interface StorageConfig {
  endpoint: string
  /** Host the BROWSER uses for presigned URLs (may differ from the in-network endpoint). Defaults to `endpoint`. */
  publicEndpoint?: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  /** Timeout of every server-side request, so a dead object store never hangs a request or a worker. */
  timeoutMs?: number
}

export class StorageUnavailableError extends Error {
  constructor(readonly op: string, readonly detail: string) { super(`object storage unavailable (${op}): ${detail}`) }
}

const KEY_RE = /^(quarantine|clean)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const assertSafeKey = (key: string): void => {
  if (!KEY_RE.test(key)) throw new Error('refusing an object key that is not server-generated')
}

const sha256hex = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
const hmac = (key: Buffer | string, data: string): Buffer => createHmac('sha256', key).update(data).digest()
const rfc3986 = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const amzDate = (d: Date): string => d.toISOString().replace(/[:-]|\.\d{3}/g, '')

export interface ObjectHead { size: number; contentType: string | null }

/** What the application needs from an object store. Tests substitute failing/slow fakes through this seam. */
export interface ObjectStore {
  readonly bucket: string
  presignPut(key: string, o: { contentType: string; contentLength: number; expiresSec: number; now: Date }): string
  presignGet(key: string, o: { expiresSec: number; now: Date; downloadName: string; contentType: string }): string
  ensureBucket(): Promise<void>
  head(key: string): Promise<ObjectHead | null>
  get(key: string, maxBytes: number): Promise<Buffer | null>
  put(key: string, body: Buffer, contentType: string): Promise<void>
  delete(key: string): Promise<void>
}

export class S3Client implements ObjectStore {
  constructor(private readonly cfg: StorageConfig) {}

  get bucket(): string { return this.cfg.bucket }

  private signingKey(date: string): Buffer {
    return hmac(hmac(hmac(hmac(`AWS4${this.cfg.secretAccessKey}`, date), this.cfg.region), 's3'), 'aws4_request')
  }

  private canonicalPath(key: string): string {
    return `/${rfc3986(this.cfg.bucket)}${key ? `/${key.split('/').map(rfc3986).join('/')}` : ''}`
  }

  /** Signs a request; returns the signature for the given canonical pieces. */
  private signature(now: Date, canonicalRequest: string): { sig: string; scope: string; date: string } {
    const stamp = amzDate(now)
    const date = stamp.slice(0, 8)
    const scope = `${date}/${this.cfg.region}/s3/aws4_request`
    const toSign = `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${sha256hex(canonicalRequest)}`
    return { sig: createHmac('sha256', this.signingKey(date)).update(toSign).digest('hex'), scope, date }
  }

  /** Presigned URL: authorization lives in the query string, valid for `expiresSec`, scoped to ONE method + key (+ signed headers). */
  private presign(method: 'GET' | 'PUT', key: string, expiresSec: number, now: Date, signedHeaders: Record<string, string>, extraQuery: Record<string, string> = {}): string {
    assertSafeKey(key)
    const base = new URL(this.cfg.publicEndpoint ?? this.cfg.endpoint)
    const headers: Record<string, string> = { host: base.host, ...Object.fromEntries(Object.entries(signedHeaders).map(([k, v]) => [k.toLowerCase(), v.trim()])) }
    const names = Object.keys(headers).sort()
    const stamp = amzDate(now)
    const query: Record<string, string> = {
      ...extraQuery,
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.cfg.accessKeyId}/${stamp.slice(0, 8)}/${this.cfg.region}/s3/aws4_request`,
      'X-Amz-Date': stamp,
      'X-Amz-Expires': String(expiresSec),
      'X-Amz-SignedHeaders': names.join(';'),
    }
    const canonicalQuery = Object.keys(query).sort().map((k) => `${rfc3986(k)}=${rfc3986(query[k] as string)}`).join('&')
    const path = this.canonicalPath(key)
    const canonicalRequest = [method, path, canonicalQuery, names.map((n) => `${n}:${headers[n]}\n`).join(''), names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n')
    const { sig } = this.signature(now, canonicalRequest)
    return `${base.protocol}//${base.host}${path}?${canonicalQuery}&X-Amz-Signature=${sig}`
  }

  /** Presigned PUT bound to the exact Content-Type and Content-Length the server approved. */
  presignPut(key: string, o: { contentType: string; contentLength: number; expiresSec: number; now: Date }): string {
    return this.presign('PUT', key, o.expiresSec, o.now, { 'content-type': o.contentType, 'content-length': String(o.contentLength) })
  }

  /** Presigned GET that forces a download (never inline rendering) under a sanitized file name. */
  presignGet(key: string, o: { expiresSec: number; now: Date; downloadName: string; contentType: string }): string {
    const disposition = `attachment; filename="${o.downloadName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`
    return this.presign('GET', key, o.expiresSec, o.now, {}, { 'response-content-disposition': disposition, 'response-content-type': o.contentType })
  }

  private async request(op: string, method: string, key: string, body?: Buffer, headers: Record<string, string> = {}): Promise<Response> {
    if (key) assertSafeKey(key)
    const now = new Date()
    const base = new URL(this.cfg.endpoint)
    const payloadHash = sha256hex(body ?? '')
    const all: Record<string, string> = { host: base.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate(now), ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) }
    const names = Object.keys(all).sort()
    const path = this.canonicalPath(key)
    const canonicalRequest = [method, path, '', names.map((n) => `${n}:${String(all[n]).trim()}\n`).join(''), names.join(';'), payloadHash].join('\n')
    const { sig, scope } = this.signature(now, canonicalRequest)
    const authorization = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}`
    try {
      const sendBody = body === undefined ? undefined : new Uint8Array(body)
      return await fetch(`${base.protocol}//${base.host}${path}`, { method, headers: { ...all, authorization }, body: sendBody, signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 15_000) })
    } catch (e) {
      throw new StorageUnavailableError(op, e instanceof Error ? e.name : 'error')
    }
  }

  private async expect(op: string, res: Response, ok: number[]): Promise<void> {
    if (ok.includes(res.status)) return
    await res.arrayBuffer().catch(() => undefined)
    throw new StorageUnavailableError(op, `status ${res.status}`)
  }

  async ensureBucket(): Promise<void> {
    const res = await this.request('ensureBucket', 'PUT', '')
    await this.expect('ensureBucket', res, [200, 409])
  }

  /** `null` = the object does not exist. Any other failure is "storage unavailable", never "missing". */
  async head(key: string): Promise<ObjectHead | null> {
    const res = await this.request('head', 'HEAD', key)
    if (res.status === 404) return null
    await this.expect('head', res, [200])
    return { size: Number(res.headers.get('content-length') ?? '-1'), contentType: res.headers.get('content-type') }
  }

  async get(key: string, maxBytes: number): Promise<Buffer | null> {
    const res = await this.request('get', 'GET', key)
    if (res.status === 404) { await res.arrayBuffer().catch(() => undefined); return null }
    await this.expect('get', res, [200])
    const declared = Number(res.headers.get('content-length') ?? '0')
    if (declared > maxBytes) { await res.body?.cancel().catch(() => undefined); throw new RangeError('object larger than the allowed size') }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) throw new RangeError('object larger than the allowed size')
    return buf
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const res = await this.request('put', 'PUT', key, body, { 'content-type': contentType })
    await this.expect('put', res, [200])
  }

  async delete(key: string): Promise<void> {
    const res = await this.request('delete', 'DELETE', key)
    await this.expect('delete', res, [200, 204, 404])
  }
}
