import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Career, newCareer } from "../src/domain/Career.ts"
import { newMatch } from "../src/domain/Match.ts"
import { lineUp } from "../src/domain/Piece.ts"
import { MatchEvent, Step } from "../src/domain/Rules.ts"
import { emptyScorebook, leadersIn, record } from "../src/domain/Scorebook.ts"
import { advance, startGame, undo } from "../src/game/state.ts"

const match = newMatch({ seed: 1, pace: "Rapid" })
const tile = { x: 7, y: 5 }
const queen = "Ivory/queen"
const rook = "Ivory/rook"
const pawn = "Ivory/striker"
const rival = "Ebony/rook"

const tally = (...events: ReadonlyArray<MatchEvent>) =>
  record(emptyScorebook, match, events).tallies
const pass = MatchEvent.Passed({ by: queen, to: pawn })
const goal = MatchEvent.Scored({ by: pawn, side: "Ivory", chance: 50 })

test("the last pass before a goal is the assist", () => {
  const tallies = tally(MatchEvent.Passed({ by: rook, to: queen }), pass, goal)
  expect(tallies[queen]).toMatchObject({ passes: 1, assists: 1 })
  expect(tallies[rook]).toMatchObject({ passes: 1, assists: 0 })
  expect(tallies[pawn]).toMatchObject({ goals: 1, assists: 0 })
})

test("losing the ball in between means no assist", () => {
  const tallies = tally(
    pass,
    MatchEvent.Tackled({ by: rival, on: pawn, stole: true }),
    MatchEvent.Tackled({ by: pawn, on: rival, stole: true }),
    goal
  )
  expect(tallies[queen]).toMatchObject({ passes: 1, assists: 0 })
  expect(tallies[pawn]).toMatchObject({ tackles: 1, goals: 1 })
})

test("a ball into space counts once a team-mate gets to it", () => {
  const space = MatchEvent.PlayedIntoSpace({ by: queen, tile })
  expect(tally(space)[queen]).toBeUndefined()
  expect(tally(space, MatchEvent.CollectedBall({ by: rival }))[queen])
    .toBeUndefined()
  expect(tally(space, MatchEvent.CollectedBall({ by: queen }))[queen])
    .toBeUndefined()
  expect(tally(space, MatchEvent.CollectedBall({ by: pawn }), goal)[queen])
    .toMatchObject({ passes: 1, assists: 1 })
})

test("shootout goals and saves don't count", () => {
  expect(tally(MatchEvent.PenaltyTaken({
    side: "Ivory",
    shooter: pawn,
    keeper: "Ebony/king",
    shot: "Left",
    save: "Right",
    scored: true
  }))).toEqual({})
})

test("undoing a pass takes it out of the book", () => {
  const start = startGame({ seed: 1, pace: "Rapid" })
  const { model } = advance(
    start,
    Step.Pass({ id: pawn, to: { x: 6, y: 5 } })
  )
  expect(model.past).toHaveLength(1)
  expect(model.book).not.toEqual(emptyScorebook)
  expect(undo(model).book).toEqual(emptyScorebook)
})

test("everyone level at the top leads, and nobody leads with nothing", () => {
  const squad = lineUp("Ivory")
  const tallies = tally(goal, MatchEvent.Scored({ by: queen, side: "Ivory", chance: 50 }))
  const { count, pieces } = leadersIn(squad, tallies, "goals")
  expect(count).toBe(1)
  expect(pieces.map(({ id }) => id)).toEqual([queen, pawn])
  expect(leadersIn(squad, tallies, "saves")).toEqual({ count: 0, pieces: [] })
})

test("a career saved before there were tallies still loads", () => {
  const { tallies, ...old } = newCareer({
    seed: 1,
    pace: "Rapid",
    squad: lineUp("Ivory")
  })
  expect(tallies).toEqual({})
  expect(Schema.decodeUnknownSync(Career)(JSON.parse(JSON.stringify(old))).tallies)
    .toEqual({})
})
