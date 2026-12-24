import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

/**
 * The game is static files, and one Worker serves them. Its script only sees
 * `/api`, where every online match is a Durable Object of its own.
 * State lives in Cloudflare because a CI runner keeps nothing between deploys.
 */
export default Alchemy.Stack(
  "ChessBall",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state()
  },
  Effect.gen(function*() {
    const site = yield* Cloudflare.Website.StaticSite("Site", {
      command: "bun run build",
      outdir: "dist",
      main: "./src/server/worker.ts",
      assets: { runWorkerFirst: ["/api/*"] },
      env: {
        ROOMS: Cloudflare.DurableObject("MatchRoom"),
        // Per address: enough for two players behind one router who keep
        // reconnecting, and too few to guess at invitations.
        LIMITER: Cloudflare.RateLimit("LIMITER", {
          namespaceId: 1001,
          simple: { limit: 60, period: 60 }
        })
      },
      // Cloudflare adds the DNS record and the certificate for it.
      domain: "chessball.rutdal.se"
    })
    return { url: site.url }
  })
)
