import path from "node:path";
import { defineConfig } from "vitest/config";

// Reconstruído (arquivo original não fornecido): alias "@/..." -> src/ e ambiente node.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
