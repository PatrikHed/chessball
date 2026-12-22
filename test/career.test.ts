import { describe, expect, test } from "bun:test"
import { sameTile } from "../src/domain/Board.ts"
import {
  applyUpgrade,
  careerLevel,
  CAREER_ROUNDS,
  eligibleTargets,
  matchSeed,
  newCareer,
  opponentSetup,
  Upgrade,
  upgradeOptions,
  upgradeText,
  upgradeTitle
} from "../src/domain/Career.ts"
import { newMatch } from "../src/domain/Match.ts"
import { lineUp, otherKindsOf, profiles } from "../src/domain/Piece.ts"
import { pieceById } from "../src/domain/Rules.ts"

const start = () =>
  newCareer({ seed: 42, pace: "Rapid", squad: lineUp("Ivory") })

describe("career upgrades", () => {
  test("merging adds the partner's moves and keeps the better stats", () => {
    const career = start()
    const upgrade = Upgrade.Merge({ target: "Chosen", kind: "Queen" })
    expect(
      eligibleTargets(career.squad, upgrade).some((piece) =>
        piece.id === "Ivory/knight-l"
      )
    ).toBe(true)
    const { squad, summary } = applyUpgrade(career, upgrade, "Ivory/knight-l")
    const merged = squad.find((piece) => piece.id === "Ivory/knight-l")!
    expect(merged.kinds).toEqual(["Knight", "Queen"])
    expect(merged.kind).toBe("Knight")
    expect(merged.stats).toEqual({
      pass: Math.max(profiles.Knight.stats.pass, profiles.Queen.stats.pass),
      shot: Math.max(profiles.Knight.stats.shot, profiles.Queen.stats.shot),
      defence: Math.max(
        profiles.Knight.stats.defence,
        profiles.Queen.stats.defence
      )
    })
    expect(summary).toContain("Knight")
  })

  test("a merged piece lists the other kinds it can act as", () => {
    const career = start()
    const { squad } = applyUpgrade(
      career,
      Upgrade.Merge({ target: "Chosen", kind: "Queen" }),
      "Ivory/knight-l"
    )
    const merged = squad.find((piece) => piece.id === "Ivory/knight-l")!
    expect(otherKindsOf(merged)).toEqual(["Queen"])
    const rook = squad.find((piece) => piece.id === "Ivory/rook")!
    expect(otherKindsOf(rook)).toEqual([])
  })

  test("replacing changes the piece and keeps its special upgrades", () => {
    const career = start()
    const learned = applyUpgrade(
      career,
      Upgrade.Ability({ ability: "SideStep" }),
      "Ivory/rook"
    )
    const withAbility = { ...career, squad: learned.squad }
    const replaced = applyUpgrade(
      withAbility,
      Upgrade.Replace({ target: "Chosen", kind: "Queen" }),
      "Ivory/rook"
    )
    const rook = replaced.squad.find((piece) => piece.id === "Ivory/rook")!
    expect(rook).toMatchObject({
      kind: "Queen",
      kinds: ["Queen"],
      stats: profiles.Queen.stats,
      abilities: ["SideStep"]
    })
  })

  test("extra range grows one piece's range", () => {
    const career = start()
    const { squad } = applyUpgrade(
      career,
      Upgrade.ExtraRange({ range: "Tackle" }),
      "Ivory/rook"
    )
    expect(squad.find((piece) => piece.id === "Ivory/rook")?.ranges.tackle)
      .toBe(1)
  })

  test("an extra pawn joins the squad with a clear square", () => {
    const career = start()
    const { squad } = applyUpgrade(career, Upgrade.ExtraPawn(), null)
    expect(squad).toHaveLength(9)
    const pawn = squad.find((piece) => piece.id === "Ivory/extra-1")!
    expect(pawn.kind).toBe("Pawn")
    expect(pawn.anchor).toBeDefined()
    expect(
      squad.filter((piece) => sameTile(piece.anchor, pawn.anchor))
    ).toHaveLength(1)
    const match = newMatch({
      seed: 1,
      pace: "Rapid",
      ivory: squad,
      firstKickOff: "Ebony"
    })
    expect(match.pieces).toHaveLength(17)
    expect(new Set(match.pieces.map(({ tile }) => `${tile.x},${tile.y}`)).size)
      .toBe(17)
    expect(pieceById(match, "Ivory/extra-1")).toBeDefined()
  })

  test("a random upgrade changes a random piece", () => {
    const career = start()
    const upgrade = Upgrade.Replace({ target: "Random", kind: "Queen" })
    const { squad } = applyUpgrade(career, upgrade, null)
    const changed = squad.filter((piece, index) =>
      piece.kind !== career.squad[index]!.kind
    )
    expect(changed).toHaveLength(1)
    expect(changed[0]!.kind).toBe("Queen")
  })

  test("the draft offers three valid, repeatable upgrades", () => {
    const career = start()
    const options = upgradeOptions(career, 0)
    expect(options).toHaveLength(3)
    expect(new Set(options.map((upgrade) =>
      `${upgrade._tag}:${JSON.stringify(upgrade)}`
    )).size).toBe(3)
    expect(upgradeOptions(career, 0)).toEqual(options)
    for (const upgrade of options) {
      expect(upgradeTitle(upgrade).length).toBeGreaterThan(0)
      expect(upgradeText(upgrade).length).toBeGreaterThan(0)
    }
  })

  test("each round has its own match seed and rival level", () => {
    const career = start()
    expect(matchSeed(career)).not.toBe(matchSeed({ ...career, round: 1 }))
    expect(careerLevel(career)).toBe("Amateur")
    expect(careerLevel({ round: CAREER_ROUNDS - 1 })).toBe("Grandmaster")
  })

  test("team upgrades add an order and unlock a substitution", () => {
    const career = start()
    const order = applyUpgrade(career, Upgrade.ExtraOrder(), null)
    expect(order.orders).toBe(1)
    const sub = applyUpgrade(career, Upgrade.Substitution(), null)
    expect(sub.substitution).toBe(true)
    expect(sub.orders).toBe(0)
  })

  test("Dribbler can be upgraded into Garrincha", () => {
    const career = start()
    const dribbled = applyUpgrade(
      career,
      Upgrade.Dribbler(),
      "Ivory/knight-l"
    )
    const withDribbler = { ...career, squad: dribbled.squad }
    const dribbler = withDribbler.squad.find((piece) =>
      piece.id === "Ivory/knight-l"
    )!
    expect(dribbler.abilities).toContain("Dribbler")
    expect(
      eligibleTargets(withDribbler.squad, Upgrade.Garrincha()).map(({ id }) =>
        id
      )
    ).toEqual(["Ivory/knight-l"])
    const garrincha = applyUpgrade(
      withDribbler,
      Upgrade.Garrincha(),
      "Ivory/knight-l"
    )
    const upgraded = garrincha.squad.find((piece) =>
      piece.id === "Ivory/knight-l"
    )!
    expect(upgraded.abilities).toContain("Garrincha")
    expect(upgraded.abilities).not.toContain("Dribbler")
  })

  test("piece upgrades set Cannon shot, Keeper's reach, Tireless and Captain", () => {
    const career = start()
    const cannon = applyUpgrade(career, Upgrade.CannonShot(), "Ivory/rook")
    expect(
      cannon.squad.find((piece) => piece.id === "Ivory/rook")?.ranges.shot
    ).toBe(2)
    const keeper = applyUpgrade(career, Upgrade.KeeperReach(), "Ivory/king")
    const king = keeper.squad.find((piece) => piece.id === "Ivory/king")!
    expect(king.abilities).toContain("KeeperReach")
    expect(king.ranges.tackle).toBe(1)
    const tired = applyUpgrade(career, Upgrade.Tireless(), "Ivory/queen")
    expect(
      tired.squad.find((piece) => piece.id === "Ivory/queen")?.abilities
    ).toContain("Tireless")
    const captain = applyUpgrade(career, Upgrade.Captain(), "Ivory/queen")
    const queen = captain.squad.find((piece) => piece.id === "Ivory/queen")!
    expect(queen.abilities).toContain("Captain")
    expect(eligibleTargets(captain.squad, Upgrade.Captain())).toHaveLength(0)
  })

  test("Promotion path moves a Pawn's kick-off square forward", () => {
    const career = start()
    const before = career.squad.find((piece) =>
      piece.id === "Ivory/striker"
    )!.anchor
    const { squad } = applyUpgrade(
      career,
      Upgrade.PromotionPath(),
      "Ivory/striker"
    )
    const after = squad.find((piece) => piece.id === "Ivory/striker")!.anchor
    expect(after.x).toBeGreaterThan(before.x)
    expect(
      eligibleTargets(squad, Upgrade.PromotionPath()).length
    ).toBeGreaterThan(0)
  })

  test("Long passer is a King upgrade that replaces the random clear", () => {
    const career = start()
    const upgrade = Upgrade.LongPasser()
    expect(eligibleTargets(career.squad, upgrade).map(({ id }) => id))
      .toEqual(["Ivory/king"])
    const { squad } = applyUpgrade(career, upgrade, "Ivory/king")
    expect(squad.find((piece) => piece.id === "Ivory/king")?.abilities)
      .toContain("LongPasser")
    expect(eligibleTargets(squad, upgrade)).toHaveLength(0)
  })

  test("using the reroll changes the draft options", () => {
    const career = start()
    expect(career.rerolls).toBe(1)
    const before = upgradeOptions(career, 0)
    const after = upgradeOptions({ ...career, rerolls: 0 }, 0)
    expect(after).not.toEqual(before)
  })

  test("a career lasts longer than five matches and the opponent grows", () => {
    expect(CAREER_ROUNDS).toBeGreaterThan(5)
    const career = start()
    const none = opponentSetup({ ...career, round: 0 })
    expect(none.upgrades).toHaveLength(0)
    const two = opponentSetup({ ...career, round: 2 })
    expect(two.upgrades).toHaveLength(2)
    const four = opponentSetup({ ...career, round: 4 })
    expect(four.upgrades).toHaveLength(4)
    expect([...four.upgrades.slice(0, 2)]).toEqual([...two.upgrades])
    expect(four.squad.every((piece) => piece.side === "Ebony")).toBe(true)
    expect(four.squad.length).toBeGreaterThanOrEqual(8)
    expect([
      ...opponentSetup({ ...career, seed: career.seed + 1, round: 4 }).upgrades
    ]).not.toEqual([...four.upgrades])
  })

  test("an opponent never trades a piece for a worse one", () => {
    const worth = { King: 0, Pawn: 1, Knight: 3, Bishop: 3, Rook: 5, Queen: 9 }
    for (let seed = 1; seed <= 200; seed++) {
      let before = opponentSetup({ seed, pace: "Rapid", round: 0 })
      for (let round = 1; round < CAREER_ROUNDS; round++) {
        const after = opponentSetup({ seed, pace: "Rapid", round })
        expect(after.upgrades).toHaveLength(round)
        for (const piece of before.squad) {
          const next = after.squad.find(({ id }) => id === piece.id)!
          const best = (kinds: typeof piece.kinds) =>
            Math.max(...kinds.map((kind) => worth[kind]))
          expect(best(next.kinds)).toBeGreaterThanOrEqual(best(piece.kinds))
        }
        before = after
      }
    }
  })

  test("opponent upgrades play in the match with their extra pieces and orders", () => {
    const career = start()
    const setup = opponentSetup({ ...career, round: 4 })
    const match = newMatch({
      seed: 7,
      pace: "Rapid",
      ebony: setup.squad,
      ebonyOrders: 5 + setup.orders
    })
    expect(match.pieces.filter((piece) => piece.side === "Ebony"))
      .toHaveLength(setup.squad.length)
    expect(match.orderLimits.Ebony).toBe(5 + setup.orders)
    expect(new Set(match.pieces.map(({ tile }) => `${tile.x},${tile.y}`)).size)
      .toBe(match.pieces.length)
  })
})
