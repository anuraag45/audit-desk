import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Fixed test-only env so getEnv() passes without touching real secrets.
    env: {
      MONGODB_URI: "mongodb://placeholder-overridden-by-tests",
      AUTH_SECRET: "test-secret-test-secret-test-secret-123456",
    },
    // First run downloads a mongod binary; allow time.
    hookTimeout: 120000,
    testTimeout: 30000,
  },
});
