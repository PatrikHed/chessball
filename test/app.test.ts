import { Story } from "@effect/ui/testing"
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { App, AppMessage, DrawSeed } from "../src/App.ts"
import {
  CAREER_ROUNDS,
  eligibleTargets,
  matchSeed
} from "../src/domain/Career.ts"

test("a career starts, drafts an upgrade and ends after the last round", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 1234, forCareer: true })
      )
    expect(story.model.career?.round).toBe(0)
    expect(story.model.seed).toBe(matchSeed(story.model.career!))

    for (let round = 0; round < CAREER_ROUNDS - 1; round++) {
      story.send(AppMessage.CareerFinished({ won: true }))
      expect(story.model.seed).toBeNull()
      expect(story.model.career?.pending).toBe(true)
      expect(story.model.draft?.options).toHaveLength(3)
      const upgrade = story.model.draft!.options[0]!
      story.send(AppMessage.ClickedUpgrade({ upgrade }))
      const chosen = story.model.draft?.chosen
      if (chosen !== null && chosen !== undefined) {
        const id = eligibleTargets(story.model.career!.squad, chosen)[0]!.id
        story.send(AppMessage.ClickedPiece({ id }))
      }
      expect(story.model.draft?.applied).not.toBeNull()
      expect(story.model.career?.pending).toBe(false)
      story.send(AppMessage.ClickedNextMatch())
      expect(story.model.seed).not.toBeNull()
      expect(story.model.draft).toBeNull()
    }

    story.send(AppMessage.CareerFinished({ won: true }))
    expect(story.model.over).toEqual({ won: true, cleared: CAREER_ROUNDS })
    expect(story.model.career).toBeNull()
  }))))

test("a career draft can be rerolled once per run", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 1234, forCareer: true })
      )
      .send(AppMessage.CareerFinished({ won: true }))
    const offer = story.model.draft!.options
    expect(story.model.career?.rerolls).toBe(1)
    story.send(AppMessage.ClickedReroll())
    expect(story.model.career?.rerolls).toBe(0)
    expect(story.model.draft!.options).not.toEqual(offer)
    story.send(AppMessage.ClickedReroll())
    expect(story.model.career?.rerolls).toBe(0)
  }))))

test("losing in a career ends the run with the matches won", () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function*() {
    const story = yield* Story.make(App, {})
    story.send(AppMessage.PickedMode({ mode: "Career" }))
      .send(AppMessage.ClickedStartCareer())
      .resolve(
        DrawSeed,
        AppMessage.CompletedDrawSeed({ seed: 99, forCareer: true })
      )
      .send(AppMessage.CareerFinished({ won: false }))
    expect(story.model.over).toEqual({ won: false, cleared: 0 })
    expect(story.model.career).toBeNull()
  }))))
