import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const core = process.env.CTRA_CORE_URL ?? "http://127.0.0.1:8787";
const coreWs = core.replace(/^http/, "ws");

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": { target: core, changeOrigin: true },
      "/ws": { target: coreWs, ws: true },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: {
      "/api": { target: core, changeOrigin: true },
      "/ws": { target: coreWs, ws: true },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
