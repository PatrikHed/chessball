import { Schema } from "effect"
import { ManagerId, managerOf } from "./Managers.ts"

export const RivalryResult = Schema.Struct({
  won: Schema.Boolean,
  goalsFor: Schema.Number,
  goalsAgainst: Schema.Number
})
export type RivalryResult = typeof RivalryResult.Type

export const RivalryRecord = Schema.Struct({
  wins: Schema.Number,
  losses: Schema.Number,
  goalsFor: Schema.Number,
  goalsAgainst: Schema.Number,
  last: Schema.NullOr(RivalryResult)
})
export type RivalryRecord = typeof RivalryRecord.Type

export const RivalryLedger = Schema.Record(Schema.String, RivalryRecord)
export type RivalryLedger = typeof RivalryLedger.Type

const newRecord: RivalryRecord = {
  wins: 0,
  losses: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  last: null
}

export const recordRivalry = (
  ledger: RivalryLedger,
  manager: ManagerId,
  result: RivalryResult
): RivalryLedger => {
  const before = ledger[manager] ?? newRecord
  return {
    ...ledger,
    [manager]: {
      wins: before.wins + (result.won ? 1 : 0),
      losses: before.losses + (result.won ? 0 : 1),
      goalsFor: before.goalsFor + result.goalsFor,
      goalsAgainst: before.goalsAgainst + result.goalsAgainst,
      last: result
    }
  }
}

const meetings = (count: number): string =>
  `${count} meeting${count === 1 ? "" : "s"}`

const lastResult = ({ won, goalsFor, goalsAgainst }: RivalryResult): string => {
  const level = goalsFor === goalsAgainst
  if (won) {
    return level ? "you won on penalties" : `you won ${goalsFor}–${goalsAgainst}`
  }
  return level
    ? "you lost on penalties"
    : `you lost ${goalsFor}–${goalsAgainst}`
}

export const rivalrySummary = (
  manager: ManagerId,
  record: RivalryRecord | undefined
): string => {
  const played = (record?.wins ?? 0) + (record?.losses ?? 0)
  if (record === undefined || played === 0) return "First meeting"
  const { wins, losses, last } = record
  const standing = wins > losses
    ? `You lead ${wins}–${losses}`
    : wins < losses
    ? `${managerOf(manager).shortName} leads ${losses}–${wins}`
    : `Level at ${wins}–${losses}`
  return last === null
    ? `${standing} in ${meetings(played)}`
    : `${standing} in ${meetings(played)} · last time ${
      lastResult(last)
    }`
}
