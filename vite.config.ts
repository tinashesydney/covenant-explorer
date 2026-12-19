import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import netlify from "@netlify/vite-plugin";

export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react(), netlify()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
