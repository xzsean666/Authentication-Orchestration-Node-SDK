import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "providers/local/index": "src/providers/local/index.ts",
    "providers/supabase/index": "src/providers/supabase/index.ts",
    "plugins/storage/index": "src/plugins/storage/index.ts",
    "plugins/identity/index": "src/plugins/identity/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  target: "es2022",
});
