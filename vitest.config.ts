import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages,tools}/**/*.test.ts'],
    setupFiles: ['packages/pdf/test/onlyOwnWorker.ts'],
    // Only what hangs should be stopped. With the five seconds that are the default, a busy computer fails tests that
    // have nothing wrong with them, and with them a deploy. Where being fast is the point, a test has so much to do that
    // a slow way would take minutes.
    testTimeout: 30_000,
  },
});
