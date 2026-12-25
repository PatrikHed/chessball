import { Component } from "@effect/ui"
import { HtmlCommand } from "@effect/ui/html"
import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect, type Scope } from "effect"
import { Status } from "../src/domain/Match.ts"
import { MatchEvent, Step } from "../src/domain/Rules.ts"
import { emptyScorebook } from "../src/domain/Scorebook.ts"
import { describe } from "../src/game/commentary.ts"
import { GameNoDeps } from "../src/game/Game.ts"
import { GameMessage } from "../src/game/GameDef.ts"
import { momentumOf } from "../src/game/momentum.ts"
import { PlaySounds } from "../src/game/sounds.ts"
import { advance, startGame } from "../src/game/state.ts"

const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(effect))

test("broadcast holds the board behind the matchday intro until kick off", () =>
  run(Effect.gen(function*() {
    const story = yield* Story.make(GameNoDeps, {
      opponent: "Friend",
      pace: "Rapid",
      seed: 5,
      muted: false,
      broadcast: true
    })
    story.resolve(HtmlCommand.Focus, { found: true })
    expect(story.model.intro).toBe(true)
    story.send(GameMessage.ClickedTile({ tile: { x: 7, y: 5 } }))
    story.send(GameMessage.RequestedEndTurn())
    expect(story.model.selected).toBeNull()
    expect(story.model.match.side).toBe("Ivory")

    story.send(GameMessage.StartedMatch())
    story.expectHas(PlaySounds.make({
      cues: [{ sound: "Whistle", at: 0 }]
    })).resolve(PlaySounds, Component.noop)
      .resolve(HtmlCommand.Focus, { found: true })
    expect(story.model.intro).toBe(false)
    story.send(GameMessage.ClickedTile({ tile: { x: 7, y: 5 } }))
      .expectExact(PlaySounds.make({ cues: [{ sound: "Select", at: 0 }] }))
      .resolve(PlaySounds, Component.noop)
    expect(story.model.selected).toBe("Ivory/striker")
  })))

test("a goal in broadcast mode has a shot to replay and a scorer the crowd is behind", () => {
  const base = startGame({ seed: 5, pace: "Rapid" })
  const placed = {
    ...base,
    match: {
      ...base.match,
      ball: { _tag: "Held" as const, by: "Ivory/striker" },
      pieces: base.match.pieces.map((piece) => {
        if (piece.id === "Ivory/striker") return { ...piece, tile: { x: 12, y: 6 } }
        if (piece.id === "Ebony/king") return { ...piece, tile: { x: 14, y: 5 } }
        if (piece.id === "Ebony/rook") return { ...piece, tile: { x: 12, y: 8 } }
        return piece
      })
    }
  }
  const { model } = advance(
    placed,
    Step.Shoot({ id: "Ivory/striker", target: { x: 15, y: 6 } })
  )
  expect(model.match.status).toEqual(Status.Scored({
    side: "Ivory",
    by: "Ivory/striker"
  }))
  expect(model.action).toMatchObject({
    kind: "Shoot",
    outcome: "Scored",
    from: { x: 12, y: 6 },
    to: { x: 15, y: 6 }
  })
  expect(model.log[0]).toMatchObject({
    tone: "goal",
    kicker: "Goal!",
    piece: "Ivory/striker"
  })
  expect(momentumOf(model.match, model.book).leader).toBe("Ivory")
})

test("the crowd swings with dangerous attacks and with saves", () => {
  const even = startGame({ seed: 1, pace: "Rapid" })
  expect(momentumOf(even.match, emptyScorebook)).toEqual({
    ivory: 50,
    leader: null
  })
  const through = {
    ...even.match,
    pieces: even.match.pieces.map((piece) =>
      piece.id === "Ivory/striker"
        ? { ...piece, tile: { x: 12, y: 6 } }
        : piece
    )
  }
  const ahead = momentumOf(through, emptyScorebook)
  expect(ahead.leader).toBe("Ivory")
  expect(ahead.ivory).toBeGreaterThan(62)

  const keeper = {
    ...even.match,
    ball: { _tag: "Held" as const, by: "Ebony/king" },
    pieces: even.match.pieces.map((piece) =>
      piece.id === "Ebony/king"
        ? { ...piece, tile: { x: 2, y: 5 } }
        : piece
    )
  }
  const saved = {
    ...emptyScorebook,
    tallies: {
      "Ebony/king": {
        goals: 0,
        assists: 0,
        passes: 0,
        tackles: 0,
        interceptions: 0,
        saves: 1
      }
    }
  }
  expect(momentumOf(keeper, saved).leader).toBe("Ebony")
})

test("commentary lines name the piece and badge that the lower third shows", () => {
  const { match } = startGame({ seed: 1, pace: "Rapid" })
  expect(describe(match, MatchEvent.Saved({
    by: "Ebony/king",
    on: "Ivory/striker",
    chance: 42
  }))).toEqual({
    text: "Mordane saves from Tam (42%).",
    tone: "clash",
    kicker: "Saved!",
    piece: "Ebony/king"
  })
  expect(describe(match, MatchEvent.Tackled({
    by: "Ivory/knight-l",
    on: "Ebony/striker",
    stole: true
  }))).toMatchObject({ kicker: "Tackled", piece: "Ivory/knight-l" })
})
