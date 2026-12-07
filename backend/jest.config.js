/** @type {import('jest').Config} */
const base = {
  testEnvironment: 'node',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }],
    // `jose` ships ESM only. Node loads it through native require(esm); Jest's CommonJS module
    // runtime does not, so for tests only its files are compiled to CommonJS.
    'node_modules[\\\\/]jose[\\\\/].+\\.js$': '<rootDir>/test/support/esm-to-cjs.js',
  },
  transformIgnorePatterns: ['node_modules[\\\\/](?!jose[\\\\/])'],
}

module.exports = {
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.spec.ts'],
      setupFiles: ['<rootDir>/test/integration/env.ts'],
      setupFilesAfterEnv: ['<rootDir>/test/integration/contract-setup.ts'],
      globalSetup: '<rootDir>/test/integration/global-setup.ts',
      globalTeardown: '<rootDir>/test/integration/global-teardown.ts',
      // NOTE: Jest ignores a per-project testTimeout; the limit is applied by jest.setTimeout in contract-setup.ts. Kept for documentation.
      // argon2id hashing in loops (lockout policy tests) and 300-request rate-limit test exceed Jest's 5 s default.
      testTimeout: 30_000,
      // Needs the docker compose stack: `docker compose up -d postgres redis`
    },
  ],
}
