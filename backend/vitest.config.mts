import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 60000,
    // Un processus par fichier de test : chaque fichier a sa propre base SQLite
    // et son propre client Prisma (voir src/__tests__/helpers.ts).
    pool: "forks",
    restoreMocks: true,
    env: {
      NODE_ENV: "test",
      AUTH_MODE: "local",
      JWT_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
      AUTH_RATE_LIMIT_MAX: "1000",
    },
  },
});
