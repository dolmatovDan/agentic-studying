import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const web = fileURLToPath(new URL("./src/web", import.meta.url));
const apiPort = process.env.PORT ?? "8787";

export default defineConfig({
  root: web,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": web } },
  server: {
    port: 5173,
    proxy: { "/api": `http://localhost:${apiPort}` },
  },
  build: {
    outDir: fileURLToPath(new URL("./dist/web", import.meta.url)),
    emptyOutDir: true,
  },
});
