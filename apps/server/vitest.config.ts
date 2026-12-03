import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    env: { MM_ENV: 'test' },
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
