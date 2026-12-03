import { Redis } from 'ioredis'

export const REDIS = Symbol('REDIS')

/** BullMQ requires maxRetriesPerRequest=null on connections it uses. */
export function createRedis(url: string, name: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: null, lazyConnect: false, connectionName: name, enableReadyCheck: true })
}
