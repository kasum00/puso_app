import { Global, Module } from '@nestjs/common'
import { ENV, type Env } from '../../config/env'
import { createObjectStore, createScanner, OBJECT_STORE, SCANNER } from './index'

/** Object storage and antivirus, available to every module that needs them. Tests override the two tokens to inject failures. */
@Global()
@Module({
  providers: [
    { provide: OBJECT_STORE, useFactory: (env: Env) => createObjectStore(env), inject: [ENV] },
    { provide: SCANNER, useFactory: (env: Env) => createScanner(env), inject: [ENV] },
  ],
  exports: [OBJECT_STORE, SCANNER],
})
export class StorageModule {}
