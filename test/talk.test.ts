import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import {
  CAREER_ROUNDS,
  Career,
  newCareer,
  upgradeOptions
} from "../src/domain/Career.ts"
import { lineUp } from "../src/domain/Piece.ts"
import {
  applyTalk,
  chosenOption,
  effectIsCost,
  effectText,
  matchOrders,
  matchSubstitution,
  talkFor,
  type TalkOption
} from "../src/domain/Talk.ts"

const start = (seed = 42) =>
  newCareer({ seed, pace: "Rapid", squad: lineUp("Ivory") })

describe("touchline decisions", () => {
  test("every round has a repeatable choice of two distinct options", () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (let round = 0; round < CAREER_ROUNDS; round++) {
        const career = { ...start(seed), round }
        const talk = talkFor(career)
        expect(talkFor(career)).toEqual(talk)
        expect(talk.options).toHaveLength(2)
        expect(new Set(talk.options.map(({ id }) => id)).size).toBe(2)
        expect(talk.title.length).toBeGreaterThan(0)
        expect(talk.prompt.length).toBeGreaterThan(0)
        for (const option of talk.options) {
          expect(option.effects.length).toBeGreaterThan(0)
          for (const effect of option.effects) {
            expect(effectText(effect).length).toBeGreaterThan(0)
            expect(effectIsCost(effect)).toBe(
              effect._tag === "MatchOrders" && effect.amount < 0
            )
          }
        }
        if (round === 0) {
          expect(talk.prompt).not.toContain("undefined")
        }
      }
    }
  })

  test("a choice applies its effects once and is remembered by id", () => {
    for (let seed = 1; seed <= 80; seed++) {
      for (let round = 0; round < CAREER_ROUNDS; round++) {
        const career = { ...start(seed), round }
        const talk = talkFor(career)
        for (const option of talk.options) {
          const next = applyTalk(career, option)
          const sum = (tag: "MatchOrders" | "Reroll") =>
            option.effects.reduce(
              (total, effect) =>
                effect._tag === tag ? total + effect.amount : total,
              0
            )
          const has = (tag: string): boolean =>
            option.effects.some((effect) => effect._tag === tag)
          expect(next.talk).toBe(option.id)
          expect(next.bonusOrders).toBe(career.bonusOrders + sum("MatchOrders"))
          expect(next.orders).toBe(career.orders + (has("RunOrder") ? 1 : 0))
          expect(next.bonusSubstitution).toBe(
            career.bonusSubstitution || has("MatchSubstitution")
          )
          expect(next.rerolls).toBe(career.rerolls + sum("Reroll"))
          expect(next.blocked).toBe(career.blocked || has("Scout"))
          expect(next.extraDraft).toBe(career.extraDraft || has("DraftCard"))
          expect(chosenOption(talk, next.talk)?.id).toBe(option.id)
        }
      }
    }
  })

  test("choosing an option does not change the talk on offer", () => {
    for (let seed = 1; seed <= 30; seed++) {
      for (let round = 0; round < CAREER_ROUNDS; round++) {
        const career = { ...start(seed), round }
        const talk = talkFor(career)
        const next = applyTalk(career, talk.options[0]!)
        expect(talkFor(next)).toEqual(talk)
      }
    }
  })

  test("the long game trades two orders now for one every turn after", () => {
    let found: { career: ReturnType<typeof start>; option: TalkOption } | undefined
    for (let seed = 1; seed <= 200 && found === undefined; seed++) {
      const career = start(seed)
      const talk = talkFor(career)
      const option = talk.options.find(({ id }) => id === "longgame-buy")
      if (option !== undefined) found = { career, option }
    }
    expect(found).toBeDefined()
    const next = applyTalk(found!.career, found!.option)
    expect(next.orders).toBe(1)
    expect(next.bonusOrders).toBe(-2)
    expect(matchOrders(next)).toBe(-1)
    expect(effectIsCost(found!.option.effects[0]!)).toBe(false)
    expect(effectIsCost(found!.option.effects[1]!)).toBe(true)
  })

  test("a touchline substitution only lasts the next match", () => {
    const career = start()
    expect(matchSubstitution(career)).toBe(false)
    const option: TalkOption = {
      id: "test-shirt",
      title: "Shirt",
      text: "A trialist",
      effects: [{ _tag: "MatchSubstitution" }]
    }
    const next = applyTalk(career, option)
    expect(matchSubstitution(next)).toBe(true)
    expect(next.substitution).toBe(false)
  })

  test("an extra draft card widens the next draft to four options", () => {
    const career = start()
    const plain = upgradeOptions(career, 0)
    expect(plain).toHaveLength(3)
    const wide = upgradeOptions({ ...career, extraDraft: true }, 0)
    expect(wide).toHaveLength(4)
    expect([...wide.slice(0, 3)]).toEqual([...plain])
    expect(new Set(wide.map((upgrade) => JSON.stringify(upgrade))).size).toBe(4)
  })

  test("a career saved before touchline decisions still loads", () => {
    const full = start()
    const {
      bonusOrders,
      bonusSubstitution,
      talk,
      blocked,
      extraDraft,
      ...old
    } = full
    expect({ bonusOrders, bonusSubstitution, talk, blocked, extraDraft })
      .toEqual({
        bonusOrders: 0,
        bonusSubstitution: false,
        talk: null,
        blocked: false,
        extraDraft: false
      })
    const decoded = Schema.decodeUnknownSync(Career)(
      JSON.parse(JSON.stringify(old))
    )
    expect(decoded).toMatchObject({
      bonusOrders: 0,
      bonusSubstitution: false,
      talk: null,
      blocked: false,
      extraDraft: false
    })
  })
})
