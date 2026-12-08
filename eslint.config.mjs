import tseslint from 'typescript-eslint'
import unstring from 'eslint-plugin-unstring'

export default [
  {
    files: ['src/**/*.mjs', 'scripts/**/*.mjs'],
    linterOptions: { noInlineConfig: false, reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      parser: tseslint.parser,
      sourceType: 'module',
      ecmaVersion: 'latest',
      parserOptions: {
        project: ['./tsconfig.eslint.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { unstring },
    rules: {
      'unstring/closed-set-literal': 'error',
    },
  },
]
