import { join } from "node:path"
import { startRooms } from "./rooms.ts"

/** The site with Vite, and the match rooms that `vite.config.ts` sends `/api` to. */
const rooms = await startRooms(8787)
const vite = Bun.spawn(
  [join(import.meta.dir, "../node_modules/.bin/vite"), ...process.argv.slice(2)],
  { stdio: ["inherit", "inherit", "inherit"] }
)
const stop = () => vite.kill()
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
const code = await vite.exited
await rooms.stop()
process.exit(code)
