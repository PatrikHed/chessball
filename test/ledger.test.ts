import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import {
  emptyLedger,
  Ledger,
  MAX_RUNS,
  recordRun
} from "../src/domain/Ledger.ts"
import { managers } from "../src/domain/Managers.ts"
import { lineUp } from "../src/domain/Piece.ts"
import { recordRivalry } from "../src/domain/Rivalry.ts"

const nothing = {
  goals: 0,
  assists: 0,
  passes: 0,
  tackles: 0,
  interceptions: 0,
  saves: 0
}

describe("club ledger", () => {
  test("keeps the newest runs, with the top scorer of each", () => {
    const squad = lineUp("Ivory")
    const tallies = {
      "Ivory/queen": { ...nothing, goals: 4 },
      "Ivory/striker": { ...nothing, goals: 2 }
    }
    let ledger = emptyLedger
    for (let seed = 1; seed <= MAX_RUNS + 3; seed++) {
      ledger = recordRun(ledger, {
        seed,
        champion: seed === 5,
        cleared: seed === 5 ? 8 : 2,
        squad,
        tallies: seed === 1 ? {} : tallies
      })
    }
    expect(ledger.runs).toHaveLength(MAX_RUNS)
    expect(ledger.runs[0]).toEqual({
      seed: MAX_RUNS + 3,
      champion: false,
      cleared: 2,
      topScorer: { name: "Isolde", goals: 4 }
    })
    expect(ledger.runs.some((run) => run.champion && run.seed === 5))
      .toBe(true)
    const blank = recordRun(emptyLedger, {
      seed: 9,
      champion: false,
      cleared: 0,
      squad,
      tallies: {}
    })
    expect(blank.runs[0]?.topScorer).toBeNull()
  })

  test("runs sit beside the head-to-head record against every manager", () => {
    const squad = lineUp("Ivory")
    const rivals = recordRivalry(
      recordRivalry({}, managers[0]!.id, {
        won: true,
        goalsFor: 2,
        goalsAgainst: 1
      }),
      managers[1]!.id,
      { won: false, goalsFor: 0, goalsAgainst: 1 }
    )
    const ledger = recordRun({ runs: [], rivals }, {
      seed: 3,
      champion: false,
      cleared: 1,
      squad,
      tallies: {}
    })
    const decoded = Schema.decodeUnknownSync(Ledger)(
      JSON.parse(JSON.stringify(ledger))
    )
    expect(decoded).toEqual(ledger)
    expect(decoded.rivals[managers[0]!.id]).toMatchObject({
      wins: 1,
      losses: 0
    })
    expect(decoded.rivals[managers[1]!.id]).toMatchObject({
      wins: 0,
      losses: 1
    })
    expect(Schema.decodeUnknownSync(Ledger)({ runs: [], rivals: {} }))
      .toEqual(emptyLedger)
  })
})
