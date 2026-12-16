import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"

/**
 * The game is static files, so this is one Worker with assets and no script.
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
      // Cloudflare adds the DNS record and the certificate for it.
      domain: "chessball.rutdal.se"
    })
    return { url: site.url }
  })
)
