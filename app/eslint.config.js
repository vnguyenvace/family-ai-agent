// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // *.test.ts files are pure-logic tests run with Deno (see calendar-plan.test.ts).
    ignores: ['dist/*', '**/*.test.ts'],
  },
]);
