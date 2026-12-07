/**
 * File content rules (SECURITY_ARCHITECTURE §upload). Pure functions on bytes: nothing here executes, renders or interprets a document.
 * Allowlist (contract UploadRequest): PDF, JPEG, PNG; at most 15 MiB.
 */
export const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'] as const
export type AllowedMime = (typeof ALLOWED_MIME)[number]
export const MAX_FILE_BYTES = 15_728_640
export const isAllowedMime = (m: string): m is AllowedMime => (ALLOWED_MIME as readonly string[]).includes(m)

const EXT: Record<AllowedMime, readonly string[]> = { 'application/pdf': ['pdf'], 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'] }

export class MalformedFileError extends Error {
  constructor(readonly code: 'malformed_jpeg' | 'malformed_png') { super(code) }
}

/** The format the BYTES say they are (magic numbers), regardless of the name or the declared type. */
export function detectMime(buf: Buffer): AllowedMime | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  return null
}

/**
 * A display name only. It is never used to build a key, a path or a header without this sanitizing. Returns `null` when nothing
 * usable is left (empty, only dots/separators, control characters only).
 */
export function sanitizeFileName(raw: string): string | null {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const cleaned = base.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩"<>:|?*]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '')
  if (!cleaned || /^\.+$/.test(cleaned)) return null
  return cleaned.slice(0, 200)
}

/** The extension must agree with the declared type: `report.exe` declared as a PDF is refused, not renamed. */
export function extensionMatches(name: string, mime: AllowedMime): boolean {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name)
  return !!m && EXT[mime].includes((m[1] as string).toLowerCase())
}

/**
 * Removes embedded metadata that can carry location or identity (EXIF/XMP GPS, comments, text chunks) and checks the container
 * structure. PDFs are stored unchanged (see THREAT_MODEL: active content inside a PDF is a residual risk; downloads are forced attachments).
 */
export function stripMetadata(buf: Buffer, mime: AllowedMime): Buffer {
  if (mime === 'image/jpeg') return stripJpeg(buf)
  if (mime === 'image/png') return stripPng(buf)
  return buf
}

function stripJpeg(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new MalformedFileError('malformed_jpeg')
  const out: Buffer[] = [buf.subarray(0, 2)]
  let i = 2
  for (;;) {
    if (i + 4 > buf.length || buf[i] !== 0xff) throw new MalformedFileError('malformed_jpeg')
    const marker = buf[i + 1] as number
    if (marker === 0xff) { i += 1; continue } // fill byte
    if (marker === 0xda) { out.push(buf.subarray(i)); break } // start of scan: the rest is entropy-coded data, copied verbatim
    if (marker === 0xd9) { out.push(buf.subarray(i, i + 2)); break }
    const len = buf.readUInt16BE(i + 2)
    if (len < 2 || i + 2 + len > buf.length) throw new MalformedFileError('malformed_jpeg')
    const segment = buf.subarray(i, i + 2 + len)
    const isApp = marker >= 0xe0 && marker <= 0xef
    const keep = !isApp || marker === 0xe0 /* JFIF */ || marker === 0xee /* Adobe colour transform */
      || (marker === 0xe2 && segment.subarray(4, 15).toString('latin1') === 'ICC_PROFILE') // colour profile, no personal data
    if (keep && marker !== 0xfe) out.push(segment) // APPn kept only when listed above; COM (0xfe) always dropped
    i += 2 + len
  }
  return Buffer.concat(out)
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'])
function stripPng(buf: Buffer): Buffer {
  if (buf.length < 8 + 12 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new MalformedFileError('malformed_png')
  const out: Buffer[] = [buf.subarray(0, 8)]
  let i = 8
  let first = true
  for (;;) {
    if (i + 12 > buf.length) throw new MalformedFileError('malformed_png')
    const len = buf.readUInt32BE(i)
    const type = buf.subarray(i + 4, i + 8).toString('latin1')
    const end = i + 12 + len
    if (end > buf.length || (first && type !== 'IHDR')) throw new MalformedFileError('malformed_png')
    first = false
    if (!PNG_DROP.has(type)) out.push(buf.subarray(i, end))
    i = end
    if (type === 'IEND') break
  }
  return Buffer.concat(out)
}
