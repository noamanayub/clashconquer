import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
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
