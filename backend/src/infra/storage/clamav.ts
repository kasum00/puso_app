import net from 'node:net'

/**
 * ClamAV `clamd` client (INSTREAM over TCP; the local, approved scanner — nothing is sent to an external service).
 *
 * Fail-closed contract: the ONLY way to obtain `clean` is clamd answering exactly `stream: OK`. A refused connection, a timeout, a
 * truncated or unexpected answer, or a size-limit error is `ScannerUnavailableError`/`ScanError` — never "clean". A clean result
 * means "no known signature matched at that time"; it is not a proof that a file is safe.
 */
export class ScannerUnavailableError extends Error {
  constructor(readonly detail: string) { super(`antivirus scanner unavailable: ${detail}`) }
}

export type ScanVerdict = { verdict: 'clean' } | { verdict: 'infected'; signature: string }

export interface ScannerConfig { host: string; port: number; timeoutMs?: number }

export interface Scanner {
  scan(data: Buffer): Promise<ScanVerdict>
  /** `PING` → `PONG`; used by health checks and the abandoned-scan sweeper to decide whether to retry. */
  ping(): Promise<boolean>
}

const CHUNK = 64 * 1024

export class ClamdScanner implements Scanner {
  constructor(private readonly cfg: ScannerConfig) {}

  private talk(write: (s: net.Socket) => void): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: this.cfg.host, port: this.cfg.port })
      const chunks: Buffer[] = []
      const fail = (e: unknown): void => { socket.destroy(); reject(new ScannerUnavailableError(e instanceof Error ? e.message.slice(0, 80) : 'error')) }
      socket.setTimeout(this.cfg.timeoutMs ?? 30_000, () => fail(new Error('timeout')))
      socket.on('error', fail)
      socket.on('data', (c: Buffer) => chunks.push(c))
      socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim()))
      socket.on('connect', () => write(socket))
    })
  }

  async ping(): Promise<boolean> {
    try { return (await this.talk((s) => s.write('zPING\0'))) === 'PONG' } catch { return false }
  }

  async scan(data: Buffer): Promise<ScanVerdict> {
    const answer = await this.talk((s) => {
      s.write('zINSTREAM\0')
      for (let i = 0; i < data.length; i += CHUNK) {
        const part = data.subarray(i, i + CHUNK)
        const len = Buffer.alloc(4)
        len.writeUInt32BE(part.length)
        s.write(len); s.write(part)
      }
      s.write(Buffer.alloc(4)) // zero-length chunk ends the stream
    })
    if (answer === 'stream: OK') return { verdict: 'clean' }
    const m = /^stream: (.+) FOUND$/.exec(answer)
    if (m) return { verdict: 'infected', signature: (m[1] as string).slice(0, 100) }
    throw new ScannerUnavailableError(`unexpected answer (${answer.slice(0, 40) || 'empty'})`)
  }
}
