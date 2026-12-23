import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": fromRoot("./src"),
    },
  },
  test: {
    restoreMocks: true,
    unstubEnvs: true,
    include: ["tests/unit/**/*.test.ts"],
  },
});
