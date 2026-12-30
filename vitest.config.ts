import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/api/src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'evals/src/**/*.test.ts'],
    testTimeout: 20_000, // Hashing passwords is slow on purpose, more so with every core busy.
    // Each file starts its own database. With one per core, a developer's PC runs out of memory and
    // the databases take longer to start than the tests wait. CI has few cores and nothing else open.
    ...(process.env['CI'] ? {} : { maxWorkers: '50%' }),
    coverage: {
      include: ['packages/domain/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-support.ts', '**/index.ts'],
      thresholds: { branches: 95 },
    },
  },
});
