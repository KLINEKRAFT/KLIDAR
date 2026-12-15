// Lint for the app, the Vercel functions, the Mac connector, the bench and the tests. tsc checks types and
// unused locals; this catches the mistakes it does not.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'mcp/dist/**', 'bench/dist/**', 'node_modules/**', 'coverage/**', 'public/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // TypeScript already knows every global (fetch, Buffer, process) and reports unknown names itself.
      'no-undef': 'off',
      // A leading underscore marks a parameter or binding kept on purpose (a callback's shape, a dropped field).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // A timer declared before the closure that clears it is read before it is assigned.
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
    },
  },
);
