import { defineConfig } from "vitest/config"

export default defineConfig({
  publicDir: ".generated/public",
  test: { include: ["tests/**/*.test.ts"] },
})
