import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@sdo/cli": fileURLToPath(new URL("../cli/src/index.ts", import.meta.url)),
      "@sdo/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@sdo/forge": fileURLToPath(new URL("../forge/src/index.ts", import.meta.url)),
      "@sdo/conflicts": fileURLToPath(
        new URL("../conflicts/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
