import 'reflect-metadata'
import { createApp } from './bootstrap'
import { loadEnv } from './config/env'

async function main(): Promise<void> {
  const env = loadEnv()
  const app = await createApp(env)
  await app.listen(env.PORT)
}

main().catch((err: unknown) => {
  // Config errors list variable names only (see loadEnv).
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
