import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/**
 * Runs the real `src/server/worker.ts` on this machine, in the same `workerd`
 * that Cloudflare runs it in. Matches are kept on disk until it stops, since a
 * room that goes to sleep between moves forgets what it only had in memory.
 */
export const startRooms = async (port: number) => {
  const directory = await mkdtemp(join(tmpdir(), "chessball-rooms-"))
  const built = await Bun.build({
    entrypoints: [join(import.meta.dir, "../src/server/worker.ts")],
    outdir: directory,
    target: "browser"
  })
  if (!built.success) throw new AggregateError(built.logs, "Can't build the rooms")
  const config = join(directory, "rooms.capnp")
  await Bun.write(
    config,
    `using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "rooms", worker = .rooms),
    (name = "disk", disk = (path = "${directory}", writable = true))
  ],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "rooms")]
);

const rooms :Workerd.Worker = (
  modules = [(name = "worker", esModule = embed "worker.js")],
  compatibilityDate = "2026-10-01",
  bindings = [(name = "ROOMS", durableObjectNamespace = "MatchRoom")],
  durableObjectNamespaces = [(className = "MatchRoom", uniqueKey = "chessball", enableSql = true)],
  durableObjectStorage = (localDisk = "disk")
);
`
  )
  const server = Bun.spawn(
    [join(import.meta.dir, "../node_modules/.bin/workerd"), "serve", config],
    { stdout: "inherit", stderr: "inherit" }
  )
  const url = `http://127.0.0.1:${port}`
  for (let attempt = 0;; attempt++) {
    try {
      await fetch(`${url}/api/`)
      break
    } catch (error) {
      if (attempt >= 100 || server.exitCode !== null) throw error
      await Bun.sleep(50)
    }
  }
  return {
    url,
    stop: async () => {
      // Asked politely, it waits for every open socket.
      server.kill("SIGKILL")
      await server.exited
      await rm(directory, { recursive: true, force: true })
    }
  }
}
