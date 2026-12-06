// @ts-check
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

/**
 * Module boundaries (BACKEND_MODULE_DESIGN §3): a module may import another module only
 * through its public `index.ts`, never its internals (repositories, controllers, dto).
 * `common` and `infra` must not depend on feature modules.
 */
export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'scripts/**', 'jest.config.js', 'test/support/esm-to-cjs.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { parserOptions: { projectService: false } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Off on purpose: NestJS DI needs runtime class references for emitDecoratorMetadata;
      // `import type` on an injected class silently breaks injection.
      '@typescript-eslint/consistent-type-imports': 'off',
      'no-console': ['error', { allow: ['error'] }],
    },
  },
  {
    files: ['src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          // ../<otherModule>/<anything but index>
          regex: String.raw`^\.\./[^./][^/]*/(?!index$).+`,
          message: 'Import other modules only through their public index.ts (BACKEND_MODULE_DESIGN §3).',
        }],
      }],
    },
  },
  {
    files: ['src/common/**/*.ts', 'src/infra/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['**/modules/**'], message: 'The shared kernel must not depend on feature modules.' }],
      }],
    },
  },
  {
    files: ['test/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
)
