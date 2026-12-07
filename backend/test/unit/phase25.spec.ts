import { ADHERENCE_FORMULA } from '../../src/modules/medications'
import { addDays, daysBetween, isValidTimeZone, localDateOf, startOfLocalDay, zonedInstant } from '../../src/modules/medications/tz'
import { MedicationCreateSchema, MedicationPatchSchema, DoseEventPatchSchema } from '../../src/modules/medications/schemas'
import { detectMime, extensionMatches, isAllowedMime, MalformedFileError, sanitizeFileName, stripMetadata } from '../../src/modules/records/content'
import { assertSafeKey, S3Client } from '../../src/infra/storage/s3'

describe('time zones (schedules are wall-clock times in a zone)', () => {
  it('Vietnam has no DST: 08:00 is 01:00Z every day', () => {
    for (const d of ['2026-01-01', '2026-03-08', '2026-07-01', '2026-11-01']) expect(zonedInstant(d, '08:00', 'Asia/Ho_Chi_Minh').toISOString()).toBe(`${d}T01:00:00.000Z`)
  })
  it('spring-forward gap: a wall time that does not exist is moved forward and still occurs once', () => {
    // New York, 2026-03-08: 02:00 EST jumps to 03:00 EDT. 02:30 does not exist.
    expect(zonedInstant('2026-03-08', '02:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z') // = 03:30 EDT
    expect(zonedInstant('2026-03-08', '01:30', 'America/New_York').toISOString()).toBe('2026-03-08T06:30:00.000Z') // 01:30 EST, unchanged
    expect(zonedInstant('2026-03-08', '03:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z')
  })
  it('fall-back overlap: a repeated wall time resolves to the first occurrence only', () => {
    // New York, 2026-11-01: 02:00 EDT falls back to 01:00 EST, so 01:30 happens twice; the first is EDT (UTC-4).
    expect(zonedInstant('2026-11-01', '01:30', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z')
    expect(zonedInstant('2026-11-01', '08:00', 'America/New_York').toISOString()).toBe('2026-11-01T13:00:00.000Z') // after the change: EST
  })
  it('local day boundaries follow the zone, not UTC', () => {
    expect(localDateOf(new Date('2026-06-14T17:30:00Z'), 'Asia/Ho_Chi_Minh')).toBe('2026-06-15') // 00:30 next day in Vietnam
    expect(localDateOf(new Date('2026-06-14T16:59:59Z'), 'Asia/Ho_Chi_Minh')).toBe('2026-06-14')
    expect(startOfLocalDay('2026-06-15', 'Asia/Ho_Chi_Minh').toISOString()).toBe('2026-06-14T17:00:00.000Z')
    expect(startOfLocalDay('2026-11-01', 'America/New_York').toISOString()).toBe('2026-11-01T04:00:00.000Z') // 25-hour day starts in EDT
  })
  it('date arithmetic and zone validation', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(daysBetween('2026-01-01', '2026-01-15')).toBe(14)
    expect(isValidTimeZone('Asia/Ho_Chi_Minh')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
  })
})

describe('medication request validation', () => {
  const ok = { name: 'Thuốc thử', times: ['08:00', '20:00'] }
  it('accepts the canonical body and an empty schedule', () => {
    expect(MedicationCreateSchema.safeParse(ok).success).toBe(true)
    expect(MedicationCreateSchema.safeParse({ name: 'Khi cần', times: [] }).success).toBe(true)
  })
  it.each([
    ['unknown field', { ...ok, strength: '5mg' }],
    ['bad time', { ...ok, times: ['25:00'] }],
    ['duplicate time', { ...ok, times: ['08:00', '08:00'] }],
    ['more than 12 times', { ...ok, times: Array.from({ length: 13 }, (_, i) => `${String(i).padStart(2, '0')}:00`) }],
    ['end before start', { ...ok, startDate: '2026-02-02', endDate: '2026-02-01' }],
    ['not a calendar date', { ...ok, startDate: '2026-02-30' }],
    ['empty name', { ...ok, name: '   ' }],
    ['name too long', { ...ok, name: 'x'.repeat(121) }],
  ])('rejects %s', (_n, body) => { expect(MedicationCreateSchema.safeParse(body).success).toBe(false) })
  it('patch needs a field; dose events accept only taken/skipped/scheduled and takenAt only with taken', () => {
    expect(MedicationPatchSchema.safeParse({}).success).toBe(false)
    expect(MedicationPatchSchema.safeParse({ endDate: null }).success).toBe(true)
    expect(DoseEventPatchSchema.safeParse({ status: 'missed' }).success).toBe(false)
    expect(DoseEventPatchSchema.safeParse({ status: 'skipped', takenAt: '2026-01-01T00:00:00Z' }).success).toBe(false)
    expect(DoseEventPatchSchema.safeParse({ status: 'taken', takenAt: '2026-01-01T00:00:00Z' }).success).toBe(true)
  })
  it('states the adherence formula without a threshold', () => {
    expect(ADHERENCE_FORMULA).toMatch(/taken \/ \(taken \+ missed\)/)
    expect(ADHERENCE_FORMULA).not.toMatch(/%|threshold|good|poor/i)
  })
})

describe('file content rules', () => {
  const png = (extra: Buffer[] = []) => {
    const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]) }
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.alloc(13)), ...extra, chunk('IEND', Buffer.alloc(0))])
  }
  it('detects the real format from bytes, not from the name or declared type', () => {
    expect(detectMime(Buffer.from('%PDF-1.7\n'))).toBe('application/pdf')
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(detectMime(png())).toBe('image/png')
    expect(detectMime(Buffer.from('MZ\x90\x00'))).toBeNull() // an executable renamed to .pdf
    expect(detectMime(Buffer.alloc(0))).toBeNull()
  })
  it('allowlist and extension agreement', () => {
    expect(isAllowedMime('application/pdf')).toBe(true)
    expect(isAllowedMime('image/svg+xml')).toBe(false)
    expect(isAllowedMime('text/html')).toBe(false)
    expect(extensionMatches('scan.PDF', 'application/pdf')).toBe(true)
    expect(extensionMatches('scan.jpeg', 'image/jpeg')).toBe(true)
    expect(extensionMatches('scan.exe', 'application/pdf')).toBe(false)
    expect(extensionMatches('scan', 'application/pdf')).toBe(false)
  })
  it('sanitizes display names: no paths, control or bidi characters; nothing usable gives null', () => {
    expect(sanitizeFileName('../../etc/passwd.pdf')).toBe('passwd.pdf')
    expect(sanitizeFileName('C:\\Users\\a\\kq xét nghiệm.pdf')).toBe('kq xét nghiệm.pdf')
    expect(sanitizeFileName('a\u0000b\u202ec.pdf')).toBe('abc.pdf')
    expect(sanitizeFileName('...')).toBeNull()
    expect(sanitizeFileName('   ')).toBeNull()
    expect(sanitizeFileName('x'.repeat(500) + '.pdf')?.length).toBeLessThanOrEqual(200)
  })
  it('PNG: text/EXIF chunks removed, pixels kept; truncated or foreign input is rejected', () => {
    const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]) }
    const withMeta = png([chunk('tEXt', Buffer.from('GPS\x0010.0,106.0')), chunk('eXIf', Buffer.from('exif')), chunk('IDAT', Buffer.from('pixels'))])
    const out = stripMetadata(withMeta, 'image/png')
    expect(out.includes(Buffer.from('GPS'))).toBe(false)
    expect(out.includes(Buffer.from('pixels'))).toBe(true)
    expect(() => stripMetadata(withMeta.subarray(0, 30), 'image/png')).toThrow(MalformedFileError)
  })
  it('JPEG: APP1 (EXIF/XMP) and comments removed, JFIF and scan data kept; malformed is rejected', () => {
    const seg = (m: number, body: Buffer) => { const l = Buffer.alloc(2); l.writeUInt16BE(body.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, body]) }
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0')), seg(0xe1, Buffer.from('Exif\0\0GPSDATA')), seg(0xfe, Buffer.from('comment')), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])])
    const out = stripMetadata(jpeg, 'image/jpeg')
    expect(out.includes(Buffer.from('GPSDATA'))).toBe(false)
    expect(out.includes(Buffer.from('comment'))).toBe(false)
    expect(out.includes(Buffer.from('JFIF'))).toBe(true)
    expect(out.subarray(out.length - 9).equals(jpeg.subarray(jpeg.length - 9))).toBe(true)
    expect(() => stripMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), 'image/jpeg')).toThrow(MalformedFileError)
  })
  it('PDF is stored unchanged', () => {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF')
    expect(stripMetadata(pdf, 'application/pdf')).toBe(pdf)
  })
})

describe('object keys and presigned URLs', () => {
  const id = '0b9e4c5e-2f1a-4b43-9d6a-3d2f6c1d7a11'
  const store = new S3Client({ endpoint: 'http://127.0.0.1:9000', region: 'us-east-1', bucket: 'b', accessKeyId: 'AK', secretAccessKey: 'SK' })
  it('only server-generated keys are accepted', () => {
    expect(() => assertSafeKey(`quarantine/${id}`)).not.toThrow()
    expect(() => assertSafeKey(`clean/${id}`)).not.toThrow()
    for (const bad of ['../x', `quarantine/../${id}`, `other/${id}`, `quarantine/${id}/x`, `quarantine/${id}.pdf`, '', 'quarantine/ID', `/quarantine/${id}`]) expect(() => assertSafeKey(bad)).toThrow()
  })
  it('a PUT URL signs content-type and content-length, expires, and never contains the secret', () => {
    const url = store.presignPut(`quarantine/${id}`, { contentType: 'application/pdf', contentLength: 1234, expiresSec: 300, now: new Date('2026-12-01T00:00:00Z') })
    expect(url).toContain('X-Amz-Expires=300')
    expect(url).toMatch(/X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost/)
    expect(url).not.toContain('SK')
    expect(() => store.presignPut('quarantine/../../x', { contentType: 'application/pdf', contentLength: 1, expiresSec: 300, now: new Date() })).toThrow()
  })
  it('a GET URL forces download and sanitizes the name', () => {
    const url = store.presignGet(`clean/${id}`, { expiresSec: 60, now: new Date('2026-12-01T00:00:00Z'), downloadName: 'a"b\r\nc.pdf', contentType: 'application/pdf' })
    expect(decodeURIComponent(url)).toContain('attachment; filename="a_b__c.pdf"')
    expect(url).not.toMatch(/%0D|%0A/)
  })
})
