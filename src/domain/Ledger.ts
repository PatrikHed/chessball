import { Schema } from "effect"
import type { Piece } from "./Piece.ts"
import { RivalryRecord } from "./Rivalry.ts"
import { leadersIn, type Tallies } from "./Scorebook.ts"

export const MAX_RUNS = 8

export const RunRecord = Schema.Struct({
  seed: Schema.Number,
  champion: Schema.Boolean,
  cleared: Schema.Number,
  topScorer: Schema.NullOr(Schema.Struct({
    name: Schema.String,
    goals: Schema.Number
  }))
})
export type RunRecord = typeof RunRecord.Type

export const Ledger = Schema.Struct({
  runs: Schema.Array(RunRecord),
  rivals: Schema.Record(Schema.String, RivalryRecord)
})
export type Ledger = typeof Ledger.Type

export const emptyLedger: Ledger = { runs: [], rivals: {} }

export const rivalRecord = (
  ledger: Ledger,
  managerId: string
): RivalryRecord | undefined => ledger.rivals[managerId]

export const recordRun = (
  ledger: Ledger,
  run: {
    readonly seed: number
    readonly champion: boolean
    readonly cleared: number
    readonly squad: ReadonlyArray<Piece>
    readonly tallies: Tallies
  }
): Ledger => {
  const { count, pieces } = leadersIn(run.squad, run.tallies, "goals")
  const best = count > 0 ? pieces[0] : undefined
  const record: RunRecord = {
    seed: run.seed,
    champion: run.champion,
    cleared: run.cleared,
    topScorer: best === undefined ? null : { name: best.name, goals: count }
  }
  return { ...ledger, runs: [record, ...ledger.runs].slice(0, MAX_RUNS) }
}
