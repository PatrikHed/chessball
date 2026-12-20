import { describe, expect, test } from "bun:test"
import { CENTRE_X, CENTRE_Y, forward, indexOf, type Side, type Tile } from "../src/domain/Board.ts"
import { Ball, type Match, newMatch, Status } from "../src/domain/Match.ts"
import { type Kind, type Piece, profiles } from "../src/domain/Piece.ts"
import {
  bestShot,
  canPlay,
  carrierOf,
  chanceOf,
  dangerFrom,
  gridOf,
  isCheck,
  kicksFor,
  movesFor,
  outcomesOf,
  pieceById,
  play,
  playSeeded,
  shotChance,
  shotLinesFor,
  Step,
  tackleTarget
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
    tile,
    stats: profiles[kind].stats,
    ran: false,
    played: false,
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
    const won = play(match, Step.Tackle({ id: "rook" }), never).match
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
    const won = play(high, Step.Tackle({ id: "rook" }), never).match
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
    const won = play(two, Step.Tackle({ id: "rook" }), never).match
    // Even if the ball came straight back to them.
    const back: Match = { ...won, ball: Ball.Held({ by: "queen" }) }
    expect(() => play(back, Step.Tackle({ id: "other" }), never)).toThrow()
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
      expect(until(second, "FullTime").minute).toBe(90)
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
