import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    typecheck: {
      enabled: true,
      include: ["lib/types.test.ts"],
      tsconfig: "./tsconfig.type-tests.json",
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules/",
        "dist/",
        "test-kinde-expo/",
        "**/*.d.ts",
        "vite.config.ts",
        "vitest.config.ts",
        "eslint.config.js",
      ],
    },
    include: ["lib/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    exclude: ["node_modules/", "dist/", "test-kinde-expo/", ".git/"],
  },
  resolve: {
    alias: { "@": "/lib" },
  },
});
