import { defineConfig } from "vite";
export default defineConfig({
  server: { proxy: { "/ws": { target: "ws://127.0.0.1:8080", ws: true }, "/api": { target: "http://127.0.0.1:8080" } } },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Vendor chunk: three.js is cached independently of game code, so game updates don't re-download it.
        manualChunks: (id) => (id.includes("node_modules/three/") ? "three" : undefined),
      },
    },
  },
});
