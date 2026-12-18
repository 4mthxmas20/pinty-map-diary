const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'coverage/', 'reports/', '.stryker-tmp/', 'test-results/', 'playwright-report/', '.vercel/', 'dist/'] },
  js.configs.recommended,
  {
    files: ['server/**/*.js', 'api/**/*.js', 'eslint.config.js', 'scripts/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    // Playwright tests run in Node; code inside page.evaluate() runs in the browser
    files: ['e2e/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['server/tests/**/*.js'],
    languageOptions: { globals: { ...globals.jest } },
  },
  {
    files: ['client/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, maplibregl: 'readonly' },
    },
  },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
];
