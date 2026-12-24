import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Ports come from the repo-root .env (variables already set in the environment win).
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Vercel builds tag the web app's Sentry events with the commit unless a release is given.
process.env.VITE_SENTRY_RELEASE ??= process.env.VERCEL_GIT_COMMIT_SHA;

const apiPort = Number(process.env.API_PORT ?? 41000);
const webPort = Number(process.env.WEB_PORT ?? 41001);
// In development the browser talks to the web origin and Vite forwards /api to the API, WebSockets
// included (Socket.IO lives at /api/v1/socket.io).
const proxy = { "/api": { target: `http://localhost:${apiPort}`, changeOrigin: false, ws: true } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: { port: webPort, strictPort: true, proxy },
  preview: { port: webPort, strictPort: true, proxy },
});
