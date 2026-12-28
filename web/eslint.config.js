import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['build', '.react-router', 'test-results', 'playwright-report', 'data']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  },
  { files: ['app/**/*.{ts,tsx}'], extends: [reactHooks.configs.flat.recommended] },
  {
    // What runs in the browser must not pull in the server.
    files: ['app/**/*.{ts,tsx}', 'shared/**/*.ts'],
    ignores: ['app/**/*.server.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['**/server/**', '**/*.server*', '**/scripts/**', '**/tests/**', '**/update/**'] }] },
  },
])
