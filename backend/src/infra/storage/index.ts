import type { Env } from '../../config/env'
import { ClamdScanner, type Scanner } from './clamav'
import { S3Client, type ObjectStore } from './s3'

export { ScannerUnavailableError, ClamdScanner, type Scanner, type ScanVerdict } from './clamav'
export { S3Client, StorageUnavailableError, assertSafeKey, type ObjectStore, type ObjectHead } from './s3'

export const OBJECT_STORE = Symbol('OBJECT_STORE')
export const SCANNER = Symbol('SCANNER')

/** `null` = object storage is not configured: the files feature answers 503 and nothing is simulated. */
export function createObjectStore(env: Env): ObjectStore | null {
  if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) return null
  return new S3Client({ endpoint: env.S3_ENDPOINT, publicEndpoint: env.S3_PUBLIC_ENDPOINT, region: env.S3_REGION, bucket: env.S3_BUCKET_RECORDS, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY })
}

/** `null` = no scanner configured: files stay in quarantine (`pending_scan`) and are never released. */
export function createScanner(env: Env): Scanner | null {
  return env.CLAMAV_HOST ? new ClamdScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT }) : null
}
