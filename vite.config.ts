import { DevToolsVite } from "@effect/ui-devtools/node"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [DevToolsVite.plugin()],
  // `bun run dev` starts the match rooms here.
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } } }
})
