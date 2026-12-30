import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/api/src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'evals/src/**/*.test.ts'],
    testTimeout: 20_000, // Hashing passwords is slow on purpose, more so with every core busy.
    coverage: {
      include: ['packages/domain/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-support.ts', '**/index.ts'],
      thresholds: { branches: 95 },
    },
  },
});
