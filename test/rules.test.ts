import { describe, expect, test } from "bun:test"
import { CENTRE_X, CENTRE_Y, forward, indexOf, type Side, type Tile } from "../src/domain/Board.ts"
import { Ball, type Match, matchWinner, newMatch, Status } from "../src/domain/Match.ts"
import { type Kind, type Piece, profiles } from "../src/domain/Piece.ts"
import {
  bestShot,
  canClear,
  canPlay,
  canRun,
  carrierOf,
  chanceOf,
  clearTilesFor,
  dangerFrom,
  dangerOf,
  gridOf,
  guards,
  isCheck,
  kicksFor,
  longPassFor,
  moveRouteFor,
  movesFor,
  outcomesOf,
  pieceById,
  play,
  playSeeded,
  shotChance,
  shotLinesFor,
  shotOdds,
  Step,
  tackleTarget,
  tackleTargets
} from "../src/domain/Rules.ts"

const always = () => true
const never = () => false
const at = (x: number, y: number): Tile => ({ x, y })

/** A board with only these pieces on it. Kings stand out of the way. */
const board = (
  pieces: ReadonlyArray<readonly [id: string, side: Side, kind: Kind, tile: Tile]>,
  ball: string | Tile,
  side: Side = "Ivory"
): Match => {
  const piece = (id: string, side: Side, kind: Kind, tile: Tile): Piece => ({
    id,
    name: id,
    side,
    kind,
    kinds: [kind],
    stats: profiles[kind].stats,
    abilities: [],
    ranges: { move: 0, pass: 0, tackle: 0, shot: 0 },
    tile,
    anchor: tile,
    ran: false,
    ranAgain: false,
    played: false,
    playedAgain: false,
    dodgeUsed: false,
    tackledExtra: false,
    captainUsed: false,
    downUntil: 0
  })
  const kings = [
    piece("ivory-king", "Ivory", "King", at(0, 10)),
    piece("ebony-king", "Ebony", "King", at(14, 0))
  ].filter((king) =>
    !pieces.some(([, side, kind]) => kind === "King" && side === king.side)
  )
  return {
    ...newMatch({ seed: 1, pace: "Rapid" }),
    side,
    pieces: [...kings, ...pieces.map((args) => piece(...args))],
    ball: typeof ball === "string"
      ? Ball.Held({ by: ball })
      : Ball.Loose({ tile: ball })
  }
}

const names = (tiles: ReadonlyArray<Tile>) =>
  tiles.map(({ x, y }) => `${x},${y}`).sort()
const runs = (match: Match, id: string) =>
  names(movesFor(match, gridOf(match), pieceById(match, id)!))
const kicks = (match: Match, id: string) =>
  names(kicksFor(match, gridOf(match), pieceById(match, id)!).map(({ tile }) => tile))

describe("the line-up", () => {
  const match = newMatch({ seed: 1, pace: "Rapid" })

  test("is eight a side, one piece to a square, with Ivory's striker on the spot", () => {
    expect(match.pieces).toHaveLength(16)
    expect(new Set(names(match.pieces.map(({ tile }) => tile))).size).toBe(16)
    expect(carrierOf(match)).toMatchObject({ id: "Ivory/striker", tile: at(CENTRE_X, CENTRE_Y) })
  })

  test("keeps everyone else outside the centre circle", () => {
    for (const { id, tile } of match.pieces) {
      if (id !== "Ivory/striker") {
        expect(Math.hypot(tile.x - CENTRE_X, tile.y - CENTRE_Y)).toBeGreaterThan(1.5)
      }
    }
  })

  test("puts each side's left Bishop ahead on light and its right one behind on dark", () => {
    for (const side of ["Ivory", "Ebony"] as const) {
      const tile = (id: string) => pieceById(match, `${side}/${id}`)!.tile
      const ahead = (a: string, b: string) => (tile(a).x - tile(b).x) * forward(side)
      expect(ahead("bishop-l", "knight-l")).toBeGreaterThan(0)
      expect(ahead("knight-r", "bishop-r")).toBeGreaterThan(0)
      expect((tile("bishop-l").x + tile("bishop-l").y) % 2).toBe(1)
      expect((tile("bishop-r").x + tile("bishop-r").y) % 2).toBe(0)
    }
  })

  test("leaves nobody one run away from a shot at kick-off", () => {
    const grid = gridOf(match)
    for (const piece of match.pieces) {
      for (const tile of movesFor(match, grid, piece)) {
        expect(shotLinesFor(grid, { ...piece, tile })).toEqual([])
      }
    }
  })
})

describe("running", () => {
  test("a rook slides along files and ranks and stops at the first piece", () => {
    const match = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["wall", "Ebony", "Pawn", at(7, 4)]
    ], at(0, 0))
    expect(runs(match, "rook")).toContain("6,4")
    expect(runs(match, "rook")).not.toContain("7,4")
    expect(runs(match, "rook")).not.toContain("8,4")
    expect(runs(match, "rook")).not.toContain("6,5")
  })

  test("a knight leaps over a wall", () => {
    const match = board([
      ["knight", "Ivory", "Knight", at(5, 4)],
      ["a", "Ebony", "Pawn", at(6, 4)],
      ["b", "Ebony", "Pawn", at(6, 5)]
    ], at(0, 0))
    expect(runs(match, "knight")).toContain("7,5")
  })

  test("a bishop never leaves its colour", () => {
    const match = board([["bishop", "Ivory", "Bishop", at(5, 4)]], at(0, 0))
    for (const tile of runs(match, "bishop")) {
      const [x, y] = tile.split(",").map(Number)
      expect((x! + y!) % 2).toBe(1)
    }
  })

  test("a pawn runs two squares towards the goal it attacks", () => {
    const match = board([
      ["ivory", "Ivory", "Pawn", at(5, 2)],
      ["ebony", "Ebony", "Pawn", at(7, 5)]
    ], at(0, 0))
    expect(runs(match, "ivory")).toEqual(["4,2", "5,1", "5,3", "6,2", "7,2"])
    expect(runs(match, "ebony")).toEqual(["5,5", "6,5", "7,4", "7,6", "8,5"])
  })

  test("the ball costs a slide one square", () => {
    const free = board([["rook", "Ivory", "Rook", at(5, 4)]], at(0, 0))
    const carrying = board([["rook", "Ivory", "Rook", at(5, 4)]], "rook")
    expect(runs(free, "rook")).toContain("9,4")
    expect(runs(carrying, "rook")).not.toContain("9,4")
    expect(runs(carrying, "rook")).toContain("8,4")
  })

  test("running over a loose ball picks it up", () => {
    const match = board([["rook", "Ivory", "Rook", at(5, 4)]], at(7, 4))
    const { match: after } = play(match, Step.Move({ id: "rook", to: at(8, 4) }), never)
    expect(carrierOf(after)?.id).toBe("rook")
  })

  test("a pawn on the far line becomes a Queen", () => {
    const match = board([["pawn", "Ivory", "Pawn", at(12, 6)]], at(0, 0))
    const { match: after } = play(match, Step.Move({ id: "pawn", to: at(14, 6) }), never)
    expect(pieceById(after, "pawn")).toMatchObject({
      kind: "Queen",
      stats: profiles.Queen.stats
    })
  })
})

describe("orders", () => {
  test("a piece can run, receive and then shoot in one turn", () => {
    let match = board([
      ["queen", "Ivory", "Queen", at(11, 4)],
      ["rook", "Ivory", "Rook", at(9, 4)]
    ], "rook")
    match = play(match, Step.Move({ id: "queen", to: at(13, 4) }), never).match
    match = play(match, Step.Pass({ id: "rook", to: at(13, 4) }), never).match
    const { match: after } = play(
      match,
      Step.Shoot({ id: "queen", target: at(15, 4) }),
      // On target, then past the keeper.
      (chance) => chance > 60
    )
    expect(after.status).toEqual(Status.Scored({ side: "Ivory", by: "queen" }))
    expect(after.score).toEqual({ Ivory: 1, Ebony: 0 })
  })

  test("nobody runs twice in a turn", () => {
    const match = board([["rook", "Ivory", "Rook", at(5, 4)]], at(0, 0))
    const { match: after } = play(match, Step.Move({ id: "rook", to: at(6, 4) }), never)
    expect(() => play(after, Step.Move({ id: "rook", to: at(7, 4) }), never)).toThrow()
    expect(canPlay(after, pieceById(after, "rook")!)).toBe(true)
  })

  test("the turn passes over with fresh orders and time on the clock", () => {
    const { match } = play(newMatch({ seed: 1, pace: "Rapid" }), Step.EndTurn(), never)
    expect(match).toMatchObject({ side: "Ebony", orders: 5, minute: 3, turn: 1 })
  })
})

describe("passing", () => {
  test("a piece can pass to squares it can walk to, and the eight around it", () => {
    const match = board([
      ["rook", "Ivory", "Rook", at(4,3)]
    ], "rook")
    expect(kicks(match, "rook")).toContain("8,3")
    expect(kicks(match, "rook")).not.toContain("9,3")
    expect(kicks(match, "rook")).toContain("3,2")
    expect(kicks(match, "rook")).not.toContain("6,5")
  })

  test("a pawn passes like a queen", () => {
    const match = board([["pawn", "Ivory", "Pawn", at(4, 3)]], "pawn")
    expect(kicks(match, "pawn")).toContain("6,5")
    expect(kicks(match, "pawn")).toContain("7,6")
    expect(kicks(match, "pawn")).not.toContain("8,7")
    expect(kicks(match, "pawn")).toContain("4,6")
  })

  test("there is no pass back to the King", () => {
    const match = board([
      ["king", "Ivory", "King", at(4, 4)],
      ["rook", "Ivory", "Rook", at(5, 4)]
    ], "rook")
    expect(kicks(match, "rook")).not.toContain("4,4")
  })

  test("a piece that guards the lane can cut it, and one off it can't", () => {
    const pass = Step.Pass({ id: "rook", to: at(9, 4) })
    const guarded = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["guard", "Ebony", "Rook", at(7, 5)]
    ], "rook")
    const open = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["guard", "Ebony", "Bishop", at(7, 6)]
    ], "rook")
    expect(chanceOf(guarded, pass)).toBeLessThan(100)
    expect(chanceOf(open, pass)).toBe(100)
    expect(carrierOf(play(guarded, pass, always).match)?.id).toBe("guard")
  })

  test("a knight passes to its leaps and the eight around it, and only the landing is guarded", () => {
    const over = board([
      ["knight", "Ivory", "Knight", at(4, 4)],
      ["guard", "Ebony", "Rook", at(5, 4)]
    ], "knight")
    expect(kicks(over, "knight")).toContain("6,5")
    expect(kicks(over, "knight")).toContain("5,5")
    expect(kicks(over, "knight")).not.toContain("8,6")
    expect(chanceOf(over, Step.Pass({ id: "knight", to: at(6, 5) }))).toBe(100)
    const landing = board([
      ["knight", "Ivory", "Knight", at(4, 4)],
      ["guard", "Ebony", "Rook", at(6, 6)]
    ], "knight")
    expect(chanceOf(landing, Step.Pass({ id: "knight", to: at(6, 5) })))
      .toBeLessThan(100)
  })
})

describe("tackling", () => {
  const match = board([
    ["rook", "Ivory", "Rook", at(5, 4)],
    ["queen", "Ebony", "Queen", at(6, 4)]
  ], "queen")
  const rook = pieceById(match, "rook")!

  test("a piece tackles only on squares it captures on", () => {
    expect(tackleTarget(match, rook)?.id).toBe("queen")
    const diagonal = board([
      ["rook", "Ivory", "Rook", at(5, 3)],
      ["queen", "Ebony", "Queen", at(6, 4)]
    ], "queen")
    expect(tackleTarget(diagonal, pieceById(diagonal, "rook")!)).toBeUndefined()
  })

  test("it always wins the ball, and the loser misses their next turn", () => {
    const won = play(match, Step.Tackle({ id: "rook", on: "queen" }), never).match
    expect(carrierOf(won)?.id).toBe("rook")
    const theirs = play(won, Step.EndTurn(), never).match
    expect(canPlay(theirs, pieceById(theirs, "queen")!)).toBe(false)
    const later = play(play(theirs, Step.EndTurn(), never).match, Step.EndTurn(), never).match
    expect(canPlay(later, pieceById(later, "queen")!)).toBe(true)
  })

  test("the winner can run and then pass or shoot in the same turn", () => {
    const high = board([
      ["rook", "Ivory", "Rook", at(11, 5)],
      ["queen", "Ebony", "Queen", at(12, 5)],
      ["mate", "Ivory", "Pawn", at(11, 7)]
    ], "queen")
    const won = play(high, Step.Tackle({ id: "rook", on: "queen" }), never).match
    expect(won.orders).toBe(high.orders - 1)
    const passed = play(won, Step.Pass({ id: "rook", to: at(11, 7) }), never).match
    expect(carrierOf(passed)?.id).toBe("mate")
    const moved = play(won, Step.Move({ id: "rook", to: at(11, 4) }), never).match
    const shot = play(moved, Step.Shoot({ id: "rook", target: at(15, 4) }), (chance) => chance > 60)
    expect(shot.match.status).toEqual(Status.Scored({ side: "Ivory", by: "rook" }))
  })

  test("there is one tackle a turn", () => {
    const two = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["other", "Ivory", "Rook", at(7, 4)],
      ["queen", "Ebony", "Queen", at(6, 4)]
    ], "queen")
    const won = play(two, Step.Tackle({ id: "rook", on: "queen" }), never).match
    // Even if the ball came straight back to them.
    const back: Match = { ...won, ball: Ball.Held({ by: "queen" }) }
    expect(() => play(back, Step.Tackle({ id: "other", on: "queen" }), never)).toThrow()
  })

})

describe("shooting", () => {
  const shot = (keeper: Tile, ...others: Parameters<typeof board>[0]) =>
    board([
      ["queen", "Ivory", "Queen", at(12, 4)],
      ["keeper", "Ebony", "King", keeper],
      ...others
    ], "queen")
  const chance = (match: Match) =>
    chanceOf(match, Step.Shoot({ id: "queen", target: at(15, 4) }))

  test("a King nearer the line saves more", () => {
    expect(chance(shot(at(14, 4)))).toBeLessThan(chance(shot(at(14, 5))))
    expect(chance(shot(at(14, 5)))).toBeLessThan(chance(shot(at(14, 0))))
  })

  test("an opponent on the line may block, and a teammate is in the way", () => {
    expect(chance(shot(at(14, 0), ["b", "Ebony", "Pawn", at(13, 4)])))
      .toBeLessThan(chance(shot(at(14, 0))))
    const own = shot(at(14, 0), ["b", "Ivory", "Pawn", at(13, 4)])
    expect(shotLinesFor(gridOf(own), pieceById(own, "queen")!)
      .some(({ target }) => target.y === 4)).toBe(false)
  })

  test("a miss hands the ball and the turn to the other side", () => {
    const { match } = play(
      shot(at(14, 4)),
      Step.Shoot({ id: "queen", target: at(15, 4) }),
      never
    )
    expect(match.side).toBe("Ebony")
    expect(carrierOf(match)?.id).toBe("keeper")
  })

  test("a carrier with a line to goal gives check on the other side's turn", () => {
    const match = shot(at(14, 4))
    expect(isCheck(match)).toBe(false)
    expect(isCheck({ ...match, side: "Ebony" })).toBe(true)
  })

  test("the direct formula agrees with playing out every roll", () => {
    const match = shot(at(14, 5), ["b", "Ebony", "Pawn", at(13, 4)])
    const queen = pieceById(match, "queen")!
    const line = shotLinesFor(gridOf(match), queen).find(({ target }) => target.y === 4)!
    expect(shotChance(match, queen, line)).toBe(chance(match))
    expect(bestShot(match, gridOf(match), queen)).toBeGreaterThanOrEqual(chance(match))
  })
})

describe("the match", () => {
  const until = (match: Match, tag: Match["status"]["_tag"]) => {
    let turns = 0
    while (match.status._tag !== tag) {
      match = play(match, Step.EndTurn(), never).match
      if (++turns > 60) throw new Error(`never reached ${tag}`)
    }
    return match
  }

  test("has two halves, and the other side kicks off the second", () => {
    for (const pace of ["Blitz", "Rapid", "Classical"] as const) {
      const half = until(newMatch({ seed: 1, pace }), "HalfTime")
      expect(half.minute).toBe(45)
      const second = play(half, Step.Resume(), never).match
      expect(carrierOf(second)?.id).toBe("Ebony/striker")
      expect(until(second, "Penalties").minute).toBe(90)
    }
  })

  test("the side that concedes kicks off", () => {
    const scored: Match = {
      ...newMatch({ seed: 1, pace: "Rapid" }),
      minute: 9,
      status: Status.Scored({ side: "Ivory", by: "Ivory/queen" })
    }
    expect(carrierOf(play(scored, Step.Resume(), never).match)?.id).toBe("Ebony/striker")
  })

  test("a goal on the stroke of half-time still ends the half", () => {
    const scored: Match = {
      ...newMatch({ seed: 1, pace: "Rapid" }),
      minute: 45,
      status: Status.Scored({ side: "Ivory", by: "Ivory/queen" })
    }
    expect(play(scored, Step.Resume(), never).match.status._tag).toBe("HalfTime")
  })

  test("a promotion outlasts the next kick-off", () => {
    const start = newMatch({ seed: 1, pace: "Rapid" })
    const promoted: Match = {
      ...start,
      pieces: start.pieces.map((piece) =>
        piece.id === "Ivory/striker"
          ? { ...piece, kind: "Queen", stats: profiles.Queen.stats }
          : piece
      ),
      status: Status.Scored({ side: "Ivory", by: "Ivory/striker" })
    }
    const next = play(promoted, Step.Resume(), never).match
    expect(pieceById(next, "Ivory/striker")?.kind).toBe("Queen")
  })
})

describe("penalties", () => {
  const shootout = (): Match => ({
    ...newMatch({ seed: 1, pace: "Rapid" }),
    status: Status.Penalties(),
    side: "Ivory"
  })

  test("a level match at full-time goes to a shootout", () => {
    const match = play(
      { ...newMatch({ seed: 1, pace: "Rapid" }), half: 2, minute: 90 },
      Step.EndTurn(),
      never
    ).match
    expect(match.status).toEqual(Status.Penalties())
    expect(match.penalties).toEqual({
      kicks: [],
      score: { Ivory: 0, Ebony: 0 },
      winner: null
    })
    expect(match.side).toBe(match.firstKickOff)
  })

  test("the keeper saves when shooter and keeper pick the same side", () => {
    const { match, events } = play(
      shootout(),
      Step.Penalty({ shot: "Left", save: "Left" }),
      never
    )
    expect(match.penalties.score).toEqual({ Ivory: 0, Ebony: 0 })
    expect(match.penalties.kicks).toHaveLength(1)
    expect(match.penalties.kicks[0]).toMatchObject({
      side: "Ivory",
      shooter: "Ivory/striker",
      keeper: "Ebony/king",
      shot: "Left",
      save: "Left",
      scored: false
    })
    expect(events).toContainEqual(
      expect.objectContaining({ _tag: "PenaltyTaken", scored: false })
    )
    expect(match.side).toBe("Ebony")
    expect(match.status).toEqual(Status.Penalties())
  })

  test("a penalty is a goal when the picks differ", () => {
    const { match, events } = play(
      shootout(),
      Step.Penalty({ shot: "Right", save: "Center" }),
      never
    )
    expect(match.penalties.score).toEqual({ Ivory: 1, Ebony: 0 })
    expect(match.penalties.kicks[0]).toMatchObject({ scored: true })
    expect(events).toContainEqual(
      expect.objectContaining({ _tag: "PenaltyTaken", scored: true })
    )
    expect(match.side).toBe("Ebony")
  })

  test("the shootout ends when a side can no longer be caught", () => {
    let match = shootout()
    for (let round = 0; round < 3; round++) {
      match = play(
        match,
        Step.Penalty({ shot: "Left", save: "Right" }),
        never
      ).match
      match = play(
        match,
        Step.Penalty({ shot: "Left", save: "Left" }),
        never
      ).match
    }
    expect(match.status).toEqual(Status.FullTime())
    expect(match.penalties.score).toEqual({ Ivory: 3, Ebony: 0 })
    expect(match.penalties.winner).toBe("Ivory")
    expect(matchWinner(match)).toBe("Ivory")
  })

  test("a tie after five kicks goes to sudden death", () => {
    let match = shootout()
    for (let round = 0; round < 5; round++) {
      match = play(
        match,
        Step.Penalty({ shot: "Left", save: "Right" }),
        never
      ).match
      match = play(
        match,
        Step.Penalty({ shot: "Left", save: "Right" }),
        never
      ).match
    }
    expect(match.status).toEqual(Status.Penalties())
    expect(match.penalties.score).toEqual({ Ivory: 5, Ebony: 5 })
    match = play(
      match,
      Step.Penalty({ shot: "Left", save: "Right" }),
      never
    ).match
    expect(match.status).toEqual(Status.Penalties())
    match = play(
      match,
      Step.Penalty({ shot: "Left", save: "Left" }),
      never
    ).match
    expect(match.status).toEqual(Status.FullTime())
    expect(match.penalties.score).toEqual({ Ivory: 6, Ebony: 5 })
    expect(match.penalties.winner).toBe("Ivory")
  })

  test("a penalty cannot be taken during normal play", () => {
    expect(() =>
      play(
        newMatch({ seed: 1, pace: "Rapid" }),
        Step.Penalty({ shot: "Left", save: "Left" }),
        never
      )
    ).toThrow()
  })
})

describe("dice", () => {
  const pass = Step.Pass({ id: "rook", to: at(9, 4) })
  const match = board([
    ["rook", "Ivory", "Rook", at(5, 4)],
    ["pawn", "Ivory", "Pawn", at(6, 5)],
    ["guard", "Ebony", "Rook", at(7, 5)]
  ], "rook")

  test("the same seed plays the same way", () => {
    expect(playSeeded(match, pass)).toEqual(playSeeded(match, pass))
  })

  test("come up as often as the forecast says", () => {
    let through = 0
    let seed = 7
    for (let i = 0; i < 4000; i++) {
      const result = playSeeded({ ...match, seed }, pass)
      seed = result.match.seed
      if (result.match.ball._tag === "Loose") through++
    }
    expect(chanceOf(match, pass)).toBe(62)
    expect(Math.abs(through / 40 - 62)).toBeLessThan(3)
  })

  test("a forecast's outcomes add up to one", () => {
    const crowded = board([
      ["queen", "Ivory", "Queen", at(4, 4)],
      ["a", "Ebony", "Rook", at(6, 5)],
      ["b", "Ebony", "Rook", at(7, 3)]
    ], "queen")
    const outcomes = outcomesOf(crowded, Step.Pass({ id: "queen", to: at(7, 4) }))
    expect(outcomes).toHaveLength(3)
    expect(outcomes.reduce((sum, { probability }) => sum + probability, 0)).toBeCloseTo(1)
  })

  test("a certain step rolls nothing, so it can be taken back", () => {
    expect(playSeeded(match, Step.Move({ id: "pawn", to: at(6, 6) })).rolled).toBe(false)
    expect(playSeeded(match, pass).rolled).toBe(true)
  })
})

test("danger squares are where a side could tackle after running", () => {
  const match = board([["rook", "Ebony", "Rook", at(5, 4)]], at(0, 0))
  const danger = dangerFrom(match, "Ebony")
  // Four squares along the rank, then one more in any straight line.
  expect(danger.has(indexOf(at(10, 4)))).toBe(true)
  expect(danger.has(indexOf(at(9, 5)))).toBe(true)
  expect(danger.has(indexOf(at(9, 6)))).toBe(false)
})

test("a single piece's danger leaves out its teammates", () => {
  const match = board([
    ["rook", "Ebony", "Rook", at(5, 4)],
    ["bishop", "Ebony", "Bishop", at(9, 6)]
  ], at(0, 0))
  const rook = dangerOf(match, pieceById(match, "rook")!)
  expect(rook.has(indexOf(at(10, 4)))).toBe(true)
  expect(rook.has(indexOf(at(8, 7)))).toBe(false)
  expect(dangerOf(match, pieceById(match, "bishop")!).has(indexOf(at(8, 7))))
    .toBe(true)
  const downed = {
    ...match,
    pieces: match.pieces.map((piece) =>
      piece.id === "rook" ? { ...piece, downUntil: match.turn + 2 } : piece
    )
  }
  expect(dangerOf(downed, pieceById(downed, "rook")!).size).toBe(0)
})

describe("career abilities", () => {
  const withPiece = (
    match: Match,
    id: string,
    changes: Partial<Piece>
  ): Match => ({
    ...match,
    pieces: match.pieces.map((piece) =>
      piece.id === id ? { ...piece, ...changes } : piece
    )
  })

  test("a side-step lets a piece shift sideways before its run", () => {
    const base = board([["rook", "Ivory", "Rook", at(5, 4)]], at(0, 0))
    expect(runs(base, "rook")).not.toContain("9,3")
    const match = withPiece(base, "rook", { abilities: ["SideStep"] })
    expect(runs(match, "rook")).toContain("9,3")
    expect(runs(match, "rook")).toContain("5,3")
  })

  test("a back-step lets a leaper step backwards before it leaps", () => {
    const base = board([["knight", "Ivory", "Knight", at(5, 4)]], at(0, 0))
    expect(runs(base, "knight")).not.toContain("4,4")
    const match = withPiece(base, "knight", { abilities: ["BackStep"] })
    expect(runs(match, "knight")).toContain("4,4")
    expect(runs(match, "knight")).toContain("2,5")
  })

  test("a checkers jump leaps over an opponent before the run", () => {
    const base = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["enemy", "Ebony", "Pawn", at(6, 5)]
    ], at(0, 0))
    expect(runs(base, "rook")).not.toContain("7,6")
    const match = withPiece(base, "rook", { abilities: ["CheckersJump"] })
    expect(runs(match, "rook")).toContain("7,6")
    expect(runs(match, "rook")).toContain("10,6")
  })

  test("move routes name the bonus step, jumped piece and extra range", () => {
    const side = withPiece(
      board([["rook", "Ivory", "Rook", at(5, 4)]], at(0, 0)),
      "rook",
      { abilities: ["SideStep"] }
    )
    expect(moveRouteFor(side, pieceById(side, "rook")!, at(9, 3))).toMatchObject({
      bonus: "SideStep",
      via: at(5, 3),
      extended: false
    })

    const back = withPiece(
      board([["knight", "Ivory", "Knight", at(5, 4)]], at(0, 0)),
      "knight",
      { abilities: ["BackStep"] }
    )
    expect(moveRouteFor(back, pieceById(back, "knight")!, at(2, 5)))
      .toMatchObject({ bonus: "BackStep", via: at(4, 4) })

    const jump = withPiece(
      board([
        ["rook", "Ivory", "Rook", at(5, 4)],
        ["enemy", "Ebony", "Pawn", at(6, 5)]
      ], at(0, 0)),
      "rook",
      { abilities: ["CheckersJump"] }
    )
    expect(moveRouteFor(jump, pieceById(jump, "rook")!, at(7, 6))).toMatchObject({
      bonus: "CheckersJump",
      via: at(7, 6),
      jumped: { id: "enemy" }
    })

    const ranged = withPiece(
      board([["rook", "Ivory", "Rook", at(5, 4)]], "rook"),
      "rook",
      { ranges: { move: 1, pass: 0, tackle: 0, shot: 0 } }
    )
    expect(moveRouteFor(ranged, pieceById(ranged, "rook")!, at(9, 4)))
      .toMatchObject({ bonus: null, extended: true })
    expect(moveRouteFor(ranged, pieceById(ranged, "rook")!, at(7, 4)))
      .toMatchObject({ bonus: null, extended: false })
  })

  test("extra action lets a piece run twice in a turn", () => {
    const start = board([["rook", "Ivory", "Rook", at(5, 4)]], at(0, 0))
    const match = withPiece(start, "rook", { abilities: ["ExtraAction"] })
    const once = play(match, Step.Move({ id: "rook", to: at(6, 4) }), never).match
    expect(canRun(once, pieceById(once, "rook")!)).toBe(true)
    const twice = play(once, Step.Move({ id: "rook", to: at(7, 4) }), never).match
    expect(canRun(twice, pieceById(twice, "rook")!)).toBe(false)
  })

  test("range upgrades reach one square further", () => {
    const base = board([["rook", "Ivory", "Rook", at(5, 4)]], "rook")
    expect(runs(base, "rook")).not.toContain("9,4")
    expect(kicks(base, "rook")).not.toContain("10,4")
    const move = withPiece(base, "rook", {
      ranges: { move: 1, pass: 0, tackle: 0, shot: 0 }
    })
    expect(runs(move, "rook")).toContain("9,4")
    expect(kicks(move, "rook")).not.toContain("10,4")
    const pass = withPiece(base, "rook", {
      ranges: { move: 0, pass: 1, tackle: 0, shot: 0 }
    })
    expect(kicks(pass, "rook")).toContain("10,4")
    const far = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["carrier", "Ebony", "Queen", at(7, 4)]
    ], "carrier")
    expect(tackleTarget(far, pieceById(far, "rook")!)).toBeUndefined()
    const equipped = withPiece(far, "rook", {
      ranges: { move: 0, pass: 0, tackle: 1, shot: 0 }
    })
    expect(tackleTarget(equipped, pieceById(equipped, "rook")!)?.id)
      .toBe("carrier")
  })

  test("a ball carrier can tackle an opponent and keep the ball", () => {
    const base = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["queen", "Ebony", "Queen", at(6, 4)]
    ], "rook")
    expect(tackleTargets(base, pieceById(base, "rook")!)).toHaveLength(0)
    const match = withPiece(base, "rook", { abilities: ["CarrierTackle"] })
    const rook = pieceById(match, "rook")!
    expect(tackleTargets(match, rook).map(({ id }) => id)).toEqual(["queen"])
    const { match: after } = play(
      match,
      Step.Tackle({ id: "rook", on: "queen" }),
      never
    )
    expect(carrierOf(after)?.id).toBe("rook")
    expect(after.tackled).toBe(true)
    expect(pieceById(after, "queen")?.downUntil).toBe(match.turn + 2)
  })

  test("an attacking piece can tackle off the ball with offensive tackle", () => {
    const base = board([
      ["mate", "Ivory", "Queen", at(7, 5)],
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["queen", "Ebony", "Queen", at(6, 4)]
    ], "mate")
    expect(tackleTargets(base, pieceById(base, "rook")!)).toHaveLength(0)
    const match = withPiece(base, "rook", { abilities: ["OffensiveTackle"] })
    const { match: after } = play(
      match,
      Step.Tackle({ id: "rook", on: "queen" }),
      never
    )
    expect(carrierOf(after)?.id).toBe("mate")
    expect(pieceById(after, "queen")?.downUntil).toBe(match.turn + 2)
  })

  test("Dribbler dodges the first tackle of the match", () => {
    const base = board([
      ["carrier", "Ivory", "Queen", at(6, 4)],
      ["tackler", "Ebony", "Rook", at(5, 4)]
    ], "carrier", "Ebony")
    const match = withPiece(base, "carrier", { abilities: ["Dribbler"] })
    const tackle = Step.Tackle({ id: "tackler", on: "carrier" })
    const first = play(match, tackle, never)
    expect(first.events.some(({ _tag }) => _tag === "Dodged")).toBe(true)
    expect(carrierOf(first.match)?.id).toBe("carrier")
    expect(pieceById(first.match, "carrier")?.dodgeUsed).toBe(true)
    const afterTurn = play(play(first.match, Step.EndTurn(), never).match, Step.EndTurn(), never).match
    const second = play(afterTurn, tackle, never)
    expect(carrierOf(second.match)?.id).toBe("tackler")
  })

  test("Garrincha dodges the first tackle each turn", () => {
    const base = board([
      ["carrier", "Ivory", "Queen", at(6, 4)],
      ["tackler", "Ebony", "Rook", at(5, 4)]
    ], "carrier", "Ebony")
    const match = withPiece(base, "carrier", { abilities: ["Garrincha"] })
    const tackle = Step.Tackle({ id: "tackler", on: "carrier" })
    const first = play(match, tackle, never)
    expect(carrierOf(first.match)?.id).toBe("carrier")
    const afterTurn = play(play(first.match, Step.EndTurn(), never).match, Step.EndTurn(), never).match
    expect(pieceById(afterTurn, "carrier")?.dodgeUsed).toBe(false)
    const second = play(afterTurn, tackle, never)
    expect(carrierOf(second.match)?.id).toBe("carrier")
  })

  test("Tireless allows one tackle beyond the team's one a turn", () => {
    const base = board([
      ["mate", "Ivory", "Queen", at(9, 9)],
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["a", "Ebony", "Queen", at(6, 4)],
      ["b", "Ebony", "Queen", at(5, 5)],
      ["c", "Ebony", "Queen", at(4, 4)]
    ], "mate")
    const match = withPiece(base, "rook", {
      abilities: ["OffensiveTackle", "Tireless"]
    })
    const one = play(match, Step.Tackle({ id: "rook", on: "a" }), never).match
    expect(one.tackled).toBe(true)
    const two = play(one, Step.Tackle({ id: "rook", on: "b" }), never).match
    expect(pieceById(two, "b")?.downUntil).toBe(match.turn + 2)
    expect(pieceById(two, "rook")?.tackledExtra).toBe(true)
    expect(() => play(two, Step.Tackle({ id: "rook", on: "c" }), never))
      .toThrow()
  })

  test("a captain rallies pieces within two squares to run again", () => {
    const base = board([
      ["captain", "Ivory", "Queen", at(5, 4)],
      ["rook", "Ivory", "Rook", at(5, 5)]
    ], at(0, 0))
    const match = withPiece(base, "captain", { abilities: ["Captain"] })
    const moved = play(match, Step.Move({ id: "rook", to: at(5, 6) }), never).match
    expect(canRun(moved, pieceById(moved, "rook")!)).toBe(false)
    const rallied = play(moved, Step.Rally({ id: "captain" }), never).match
    expect(canRun(rallied, pieceById(rallied, "rook")!)).toBe(true)
    expect(pieceById(rallied, "captain")?.captainUsed).toBe(true)
    // The rally costs an order, and the rook's run comes back.
    expect(rallied.orders).toBe(moved.orders - 1 + 1)
  })

  test("a rally refunds every run it replenishes, and nothing else", () => {
    const base = board([
      ["captain", "Ivory", "Queen", at(5, 4)],
      ["double", "Ivory", "Rook", at(5, 5)],
      ["passer", "Ivory", "Queen", at(4, 4)],
      ["far", "Ivory", "Rook", at(10, 8)]
    ], at(0, 0))
    const spent: Match = {
      ...base,
      orders: 1,
      pieces: base.pieces.map((piece) => ({
        ...piece,
        abilities: piece.id === "captain" ? ["Captain"] : piece.abilities,
        ran: piece.id !== "passer",
        ranAgain: piece.id === "double",
        played: piece.id === "passer"
      }))
    }
    const rallied = play(spent, Step.Rally({ id: "captain" }), never).match
    // One for the captain's own run and two for the double runner.
    expect(rallied.orders).toBe(spent.orders - 1 + 3)
    expect(pieceById(rallied, "double")).toMatchObject({ ran: false, ranAgain: false })
    expect(pieceById(rallied, "passer")?.played).toBe(true)
    expect(pieceById(rallied, "far")?.ran).toBe(true)
  })

  test("a substitution swaps two pieces once a match", () => {
    const base = board([
      ["rook", "Ivory", "Rook", at(5, 4)],
      ["knight", "Ivory", "Knight", at(6, 5)]
    ], at(0, 0))
    const match: Match = {
      ...base,
      substitutionsLeft: { ...base.substitutionsLeft, Ivory: 1 }
    }
    const swap = Step.Swap({ first: "rook", second: "knight" })
    const { match: after } = play(match, swap, never)
    expect(pieceById(after, "rook")?.tile).toEqual(at(6, 5))
    expect(pieceById(after, "knight")?.tile).toEqual(at(5, 4))
    expect(after.substitutionsLeft.Ivory).toBe(0)
    expect(after.orders).toBe(match.orders)
    expect(() => play(after, swap, never)).toThrow()
    expect(() => play(match, Step.Swap({ first: "rook", second: "rook" }), never))
      .toThrow()
  })

  test("an extra order raises that side's order limit every turn", () => {
    const match = newMatch({ seed: 1, pace: "Rapid", ivoryOrders: 6 })
    expect(match.orders).toBe(6)
    const ebony = play(match, Step.EndTurn(), never).match
    expect(ebony.orders).toBe(5)
    const ivory = play(ebony, Step.EndTurn(), never).match
    expect(ivory.orders).toBe(6)
  })

  test("Cannon shot stretches a piece's shooting range", () => {
    const base = board([["rook", "Ivory", "Rook", at(7, 4)]], "rook")
    const rook = pieceById(base, "rook")!
    expect(shotLinesFor(gridOf(base), rook)).toHaveLength(0)
    const match = withPiece(base, "rook", {
      ranges: { ...rook.ranges, shot: 2 }
    })
    expect(shotLinesFor(gridOf(match), pieceById(match, "rook")!).length)
      .toBeGreaterThan(0)
  })

  test("Keeper's reach raises the save floor and stretches guarding", () => {
    const base = board([
      ["queen", "Ivory", "Queen", at(12, 4)],
      ["keeper", "Ebony", "King", at(14, 6)]
    ], "queen")
    const line = shotLinesFor(gridOf(base), pieceById(base, "queen")!)
      .find((candidate) => candidate.target.y === 4)!
    const normal = shotOdds(base, pieceById(base, "queen")!, line).save
    const keeper = pieceById(base, "keeper")!
    const match = withPiece(base, "keeper", {
      abilities: ["KeeperReach"],
      ranges: { ...keeper.ranges, tackle: 1 }
    })
    const reachedLine = shotLinesFor(gridOf(match), pieceById(match, "queen")!)
      .find((candidate) => candidate.target.y === 4)!
    expect(shotOdds(match, pieceById(match, "queen")!, reachedLine).save)
      .toBeGreaterThan(normal)
    expect(guards(pieceById(match, "keeper")!, at(12, 6))).toBe(true)
  })

  test("a keeper clears to a random empty square near the halfway line", () => {
    const match = board([
      ["king", "Ivory", "King", at(0, 5)],
      ["blocker", "Ebony", "Pawn", at(6, 4)]
    ], "king")
    expect(canClear(match, pieceById(match, "king")!)).toBe(true)
    const options = clearTilesFor(match)
    expect(options.length).toBeGreaterThan(0)
    for (const tile of options) {
      expect(Math.abs(tile.x - CENTRE_X)).toBeLessThanOrEqual(2)
      expect(tile.x === 6 && tile.y === 4).toBe(false)
    }
    const picked = Object.assign(never, { pick: () => 2 })
    const { match: after, events } = play(
      match,
      Step.Clear({ id: "king", to: null }),
      picked
    )
    expect(events.some(({ _tag }) => _tag === "Cleared")).toBe(true)
    expect(after.ball).toEqual(Ball.Loose({ tile: options[2]! }))
    expect(after.orders).toBe(match.orders - 1)
    expect(pieceById(after, "king")?.played).toBe(true)
    const outcomes = outcomesOf(match, Step.Clear({ id: "king", to: null }))
    expect(outcomes.length).toBe(options.length)
    expect(outcomes.reduce((sum, { probability }) => sum + probability, 0))
      .toBeCloseTo(1)
    const seeded = playSeeded(match, Step.Clear({ id: "king", to: null }))
    const seededAgain = playSeeded(match, Step.Clear({ id: "king", to: null }))
    expect(seeded.rolled).toBe(true)
    expect(seeded.match.ball).toEqual(seededAgain.match.ball)
  })

  test("Long passer aims the clearance at a chosen square near halfway", () => {
    const base = board([
      ["king", "Ivory", "King", at(0, 5)],
      ["mate", "Ivory", "Knight", at(8, 7)]
    ], "king")
    const match = withPiece(base, "king", { abilities: ["LongPasser"] })
    const king = pieceById(match, "king")!
    expect(canClear(match, king)).toBe(true)
    expect(() =>
      play(match, Step.Clear({ id: "king", to: null }), never)
    ).toThrow()
    const aimed = play(
      match,
      Step.Clear({ id: "king", to: at(7, 5) }),
      never
    )
    expect(aimed.match.ball).toEqual(Ball.Loose({ tile: at(7, 5) }))
    expect(pieceById(aimed.match, "king")?.played).toBe(true)
    const passed = play(
      match,
      Step.Clear({ id: "king", to: at(8, 7) }),
      never
    ).match
    expect(carrierOf(passed)?.id).toBe("mate")
    expect(() =>
      play(match, Step.Clear({ id: "king", to: at(10, 5) }), never)
    ).toThrow()
    expect(longPassFor(match, king, at(10, 5))).toBeUndefined()

    const guarded = board([
      ["king", "Ivory", "King", at(0, 5)],
      ["guard", "Ebony", "Rook", at(7, 4)]
    ], "king")
    const longMatch = withPiece(guarded, "king", {
      abilities: ["LongPasser"]
    })
    const clear = Step.Clear({ id: "king", to: at(7, 5) })
    expect(chanceOf(longMatch, clear)).toBeLessThan(100)
    expect(carrierOf(play(longMatch, clear, always).match)?.id).toBe("guard")
  })
})
