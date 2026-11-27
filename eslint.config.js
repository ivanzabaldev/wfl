import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/', 'node_modules/', 'coverage/', 'playwright-report/', 'test-results/'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.browser },
    rules: {
      // CMS data must never reach innerHTML (spec §12); the opt-in path will disable this locally.
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Do not use innerHTML with CMS data (spec §12).' },
        { property: 'outerHTML', message: 'Do not use outerHTML with CMS data (spec §12).' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}', 'tests/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
