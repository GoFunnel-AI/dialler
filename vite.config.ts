import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  // Locally, /api/* goes to the backend named in API_URL. Online, vercel.json does the same.
  const { API_URL } = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: API_URL ? { "/api": { target: API_URL, changeOrigin: true } } : undefined,
    },
    preview: { host: "127.0.0.1", port: 4173 },
  };
});
