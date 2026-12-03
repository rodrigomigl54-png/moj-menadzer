import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    env: { MM_ENV: 'test', MM_VOICE_PORT: '1', MM_API_ORIGIN: 'https://preview-4000.example.test' }, // port 1: guaranteed closed, so voice tests never hit a dev voice service
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
