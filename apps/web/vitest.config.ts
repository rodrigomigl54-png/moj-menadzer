// Unit tests for the static browser demo (pure logic: data layer, site adapter, rule-based agents).
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: { '@server': fileURLToPath(new URL('../server/src', import.meta.url)) } },
  test: { include: ['src/demo/**/*.test.ts'], environment: 'node' },
});
