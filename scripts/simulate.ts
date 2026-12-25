/**
 * Plays whole matches between two computer sides and prints the numbers that
 * say whether the rules are in balance.
 * `bun run simulate [matches] [ivory] [ebony] [ivory upgrades] [ebony upgrades] [ivory manager] [ebony manager]`
 */
import { Schema } from "effect"
import { opponentSetup } from "../src/domain/Career.ts"
import { ManagerId, managerOf } from "../src/domain/Managers.ts"
import { matchWinner, type Match, newMatch, ORDERS_PER_TURN } from "../src/domain/Match.ts"
import { chooseOrder, Level, type Style } from "../src/domain/Rival.ts"
import { playSeeded, Step } from "../src/domain/Rules.ts"

const [count = "20", ivory = "Professional", ebony = "Professional", ivoryUpgrades = "0", ebonyUpgrades = "0", ivoryManager = "-", ebonyManager = "-"] = process.argv.slice(2)
const level = Schema.decodeUnknownSync(Level)
const levels = { Ivory: level(ivory), Ebony: level(ebony) }
const manager = Schema.decodeUnknownSync(ManagerId)
const styleOf = (given: string): Style | undefined =>
  given === "-" ? undefined : managerOf(manager(given)).style
const styles = { Ivory: styleOf(ivoryManager), Ebony: styleOf(ebonyManager) }
const upgradeCount = (given: string): number => {
  const rounds = Number(given)
  if (!Number.isInteger(rounds) || rounds < 0) throw new Error(`Not a number of upgrades: ${given}`)
  return rounds
}
const upgrades = { Ivory: upgradeCount(ivoryUpgrades), Ebony: upgradeCount(ebonyUpgrades) }

const tally: Record<string, number> = {}
const add = (key: string, by = 1) => tally[key] = (tally[key] ?? 0) + by
let slowest = 0
let spent = 0
let decisions = 0

for (let game = 0; game < Number(count); game++) {
  // Each side draws its upgrades the way a career opponent does.
  const ivorySquad = opponentSetup({ seed: 5000 + game, pace: "Rapid", round: upgrades.Ivory }, "Ivory")
  const ebonySquad = opponentSetup({ seed: 6000 + game, pace: "Rapid", round: upgrades.Ebony }, "Ebony")
  let match: Match = newMatch({
    seed: 1000 + game,
    pace: "Rapid",
    firstKickOff: game % 2 ? "Ebony" : "Ivory",
    ivory: ivorySquad.squad,
    ebony: ebonySquad.squad,
    ivoryOrders: ORDERS_PER_TURN + ivorySquad.orders,
    ebonyOrders: ORDERS_PER_TURN + ebonySquad.orders
  })
  const pieces = match.pieces.length
  let noise = game * 7919 + 1
  const random = () => (noise = (noise * 48271) % 2147483647) / 2147483647
  while (match.status._tag !== "FullTime") {
    let step: Step = Step.Resume()
    if (match.status._tag === "Playing") {
      const start = performance.now()
      step = chooseOrder(match, levels[match.side], random, styles[match.side])
      const took = performance.now() - start
      slowest = Math.max(slowest, took)
      spent += took
      decisions++
    } else if (match.status._tag === "Penalties") {
      step = Step.Penalty({ shot: null, save: null })
    }
    const { events, match: next } = playSeeded(match, step)
    if (next.pieces.length !== pieces) throw new Error("Lost a piece")
    if (new Set(next.pieces.map(({ tile }) => `${tile.x},${tile.y}`)).size !== pieces) throw new Error("Two pieces on one square")
    add(step._tag)
    for (const event of events) {
      add(`  ${event._tag}`)
      if (event._tag === "Scored") add("  goal in the turn kicked off", match.turn === 0 ? 1 : 0)
    }
    if (step._tag === "EndTurn") add("  orders unused", match.orders)
    match = next
  }
  add("goals Ivory", match.score.Ivory)
  add("goals Ebony", match.score.Ebony)
  const gap = match.score.Ivory - match.score.Ebony
  if (gap === 0) {
    add("draws")
    add(`shootout ${matchWinner(match)}`)
  } else {
    add(gap > 0 ? "wins Ivory" : "wins Ebony")
  }
  process.stdout.write(`${match.score.Ivory}-${match.score.Ebony} `)
}
console.log("\n\nper match")
for (const key of Object.keys(tally).sort()) console.log(key.padEnd(32), (tally[key]! / Number(count)).toFixed(2))
console.log(`\nthinking: ${(spent / decisions).toFixed(0)} ms average, ${slowest.toFixed(0)} ms worst`)
