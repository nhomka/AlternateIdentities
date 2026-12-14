import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development, Vite serves the UI and forwards API/WebSocket/media requests
// to the local Worker (`wrangler dev` on :8787). In production the Worker
// serves both.
const worker = "http://localhost:8787";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from phones on your Wi-Fi for testing
    proxy: {
      "/api": worker,
      "/media": worker,
      "/parties": { target: worker, ws: true },
    },
  },
});
