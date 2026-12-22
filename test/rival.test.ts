import { expect, test } from "bun:test"
import { Ball, type Match, newMatch } from "../src/domain/Match.ts"
import { chooseOrder, Level } from "../src/domain/Rival.ts"
import { playSeeded, Step } from "../src/domain/Rules.ts"

const steady = () => 0.5

const place = (match: Match, tiles: Record<string, readonly [number, number]>): Match => ({
  ...match,
  pieces: match.pieces.map((piece) => {
    const tile = tiles[piece.id]
    return tile === undefined ? piece : { ...piece, tile: { x: tile[0], y: tile[1] } }
  })
})

test("every level plays a whole match with legal orders only", () => {
  for (const level of Level.literals) {
    let match = newMatch({ seed: 11, pace: "Blitz" })
    for (let steps = 0; match.status._tag !== "FullTime"; steps++) {
      if (steps > 500) throw new Error(`${level} never finishes`)
      const step = match.status._tag === "Playing"
        ? chooseOrder(match, level, steady)
        : match.status._tag === "Penalties"
        ? Step.Penalty({ shot: null, save: null })
        : Step.Resume()
      // An illegal step throws.
      match = playSeeded(match, step).match
      expect(new Set(match.pieces.map(({ tile }) => `${tile.x},${tile.y}`)).size).toBe(16)
    }
  }
}, 30_000)

/** Plays the rest of Ivory's turn and lists what it did. */
const turn = (match: Match): ReadonlyArray<string> => {
  const played: Array<string> = []
  while (match.side === "Ivory" && match.status._tag === "Playing" && played.length < 6) {
    const step = chooseOrder(match, "Grandmaster", steady)
    played.push(step._tag)
    match = playSeeded(match, step).match
  }
  return played
}

test("shoots when the goal is open", () => {
  const match: Match = {
    ...place(newMatch({ seed: 1, pace: "Rapid" }), {
      "Ivory/queen": [13, 4],
      "Ebony/king": [10, 8]
    }),
    ball: Ball.Held({ by: "Ivory/queen" })
  }
  expect(turn(match)).toContain("Shoot")
})

test("finds the pass to a teammate who has the shot", () => {
  // The Queen is free in front of goal. The Pawn has the ball and no shot.
  const match: Match = {
    ...place(newMatch({ seed: 3, pace: "Rapid" }), {
      "Ivory/queen": [12, 4],
      "Ivory/striker": [10, 2],
      "Ebony/rook": [11, 8],
      "Ebony/queen": [9, 8],
      "Ebony/striker": [12, 8],
      "Ebony/knight-l": [7, 8],
      "Ebony/king": [14, 7]
    }),
    ball: Ball.Held({ by: "Ivory/striker" })
  }
  const played = turn(match)
  expect(played).toContain("Pass")
  expect(played).toContain("Shoot")
})
