import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: "es" }, // the creature workers import modules that use top-level await
  build: {
    target: "es2022",
    rolldownOptions: {
      treeshake: true,
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-three", test: /node_modules[\\/]three[\\/]/ },
            { name: "vendor-rapier", test: /node_modules[\\/](@react-three[\\/]rapier|@dimforge[\\/])/ },
            { name: "vendor-react", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": { target: "http://127.0.0.1:3101", changeOrigin: false },
      "/realtime": {
        target: "http://127.0.0.1:3102",
        ws: true,
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/realtime/, ""),
      },
    },
  },
});
