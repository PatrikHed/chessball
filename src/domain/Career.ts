import { UiSchema } from "@effect/ui"
import { Effect, Schema } from "effect"
import {
  CENTRE_X,
  CENTRE_Y,
  distance,
  forward,
  onBoard,
  progress,
  type Side,
  sameTile,
  type Tile,
  tiles
} from "./Board.ts"
import { Pace } from "./Match.ts"
import {
  Ability,
  hasAbility,
  type Kind,
  lineUp,
  NO_RANGES,
  Piece,
  profiles,
  type Ranges
} from "./Piece.ts"
import type { Level } from "./Rival.ts"
import { mixSeeds, pickRandom, seededRandom } from "./Random.ts"
import { Tallies } from "./Scorebook.ts"

export const CAREER_ROUNDS = 8
export const MAX_EXTRA_ORDERS = 3
export const MAX_SHOT_RANGE = 4
const DRAFT_SIZE = 3

export const careerLevels: ReadonlyArray<Level> = [
  "Amateur",
  "Amateur",
  "Professional",
  "Professional",
  "Professional",
  "Grandmaster",
  "Grandmaster",
  "Grandmaster"
]

export const UpgradableKind = Schema.Literals([
  "Queen",
  "Rook",
  "Bishop",
  "Knight",
  "Pawn"
])
export type UpgradableKind = typeof UpgradableKind.Type

export const KindChoice = Schema.Literals([
  "Random",
  "Queen",
  "Rook",
  "Bishop",
  "Knight",
  "Pawn"
])
export type KindChoice = typeof KindChoice.Type

export const TargetChoice = Schema.Literals(["Chosen", "Random"])
export type TargetChoice = typeof TargetChoice.Type

export const RangeName = Schema.Literals(["Move", "Pass", "Tackle"])
export type RangeName = typeof RangeName.Type

export const Upgrade = UiSchema.TaggedEnum({
  ExtraPawn: {},
  Ability: { ability: Ability },
  Replace: { target: TargetChoice, kind: KindChoice },
  Merge: { target: TargetChoice, kind: KindChoice },
  ExtraRange: { range: RangeName },
  ExtraOrder: {},
  Dribbler: {},
  Garrincha: {},
  CannonShot: {},
  KeeperReach: {},
  Substitution: {},
  Tireless: {},
  Captain: {},
  PromotionPath: {},
  LongPasser: {}
})
export type Upgrade = typeof Upgrade.Type

const basicAbilities: ReadonlyArray<Ability> = [
  "SideStep",
  "BackStep",
  "CheckersJump",
  "CarrierTackle",
  "OffensiveTackle",
  "ExtraAction"
]

export const abilityNames: Record<Ability, string> = {
  SideStep: "Side-step",
  BackStep: "Back-step",
  CheckersJump: "Checkers jump",
  CarrierTackle: "Ball carrier tackle",
  OffensiveTackle: "Offensive tackle",
  ExtraAction: "Extra action",
  Dribbler: "Dribbler",
  Garrincha: "Garrincha",
  KeeperReach: "Keeper's reach",
  Tireless: "Tireless",
  Captain: "Captain's armband",
  LongPasser: "Long passer"
}

export const abilityTexts: Record<Ability, string> = {
  SideStep: "It may take one square sideways before it runs.",
  BackStep: "It may take one square backwards before it runs.",
  CheckersJump:
    "It may leap diagonally over an adjacent opponent before it runs.",
  CarrierTackle: "It can tackle an opponent while it carries the ball.",
  OffensiveTackle:
    "It can tackle an opponent while its side attacks, without the ball.",
  ExtraAction: "It can run and play twice in a turn.",
  Dribbler: "It dodges the first tackle of a match.",
  Garrincha: "It dodges the first tackle each turn.",
  KeeperReach:
    "The King saves with a higher floor and guards one square further.",
  Tireless: "It can make one extra tackle each turn.",
  Captain:
    "Once each turn, pieces within two squares of it can move again, and the orders their runs cost come back.",
  LongPasser:
    "Its clear becomes an aimed long pass to a square within two squares of the halfway line."
}

export const rangeNames: Record<RangeName, string> = {
  Move: "movement range",
  Pass: "passing range",
  Tackle: "tackling range"
}

export const rangeKeys: Record<RangeName, keyof Ranges> = {
  Move: "move",
  Pass: "pass",
  Tackle: "tackle"
}

export const RANGE_CAP = 3

export const Career = Schema.Struct({
  seed: Schema.Number,
  pace: Pace,
  /** The match being played, or the one after the pending draft. */
  round: Schema.Number,
  /** A win is waiting for an upgrade to be chosen. */
  pending: Schema.Boolean,
  squad: Schema.Array(Piece),
  /** Team-wide extra orders each turn. */
  orders: Schema.Number,
  /** Whether a substitution can be used once each match. */
  substitution: Schema.Boolean,
  /** Draft rerolls left this run. */
  rerolls: Schema.Number,
  /** Extra or missing orders for the next match only. */
  bonusOrders: Schema.Number.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(0))
  ),
  /** A substitution for the next match only. */
  bonusSubstitution: Schema.Boolean.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false))
  ),
  /** The touchline decision taken before the next match, if any. */
  talk: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
  /** Whether the next opponent has had one upgrade scouted away. */
  blocked: Schema.Boolean.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false))
  ),
  /** Whether the next draft offers one extra card. */
  extraDraft: Schema.Boolean.pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false))
  ),
  /** What the squad did in the matches so far. Older saves have none. */
  tallies: Tallies.pipe(Schema.withDecodingDefaultKey(Effect.succeed({})))
})
export type Career = typeof Career.Type

export const emptyCareer = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly side?: Side
}): Career => ({
  seed: options.seed,
  pace: options.pace,
  round: 0,
  pending: false,
  squad: lineUp(options.side ?? "Ivory"),
  orders: 0,
  substitution: false,
  rerolls: 0,
  bonusOrders: 0,
  bonusSubstitution: false,
  talk: null,
  blocked: false,
  extraDraft: false,
  tallies: {}
})

export const newCareer = (options: {
  readonly seed: number
  readonly pace: Pace
  readonly squad: ReadonlyArray<Piece>
}): Career => ({
  ...emptyCareer({ seed: options.seed, pace: options.pace }),
  squad: options.squad,
  rerolls: 1
})

export const matchSeed = (career: Pick<Career, "seed" | "round">): number =>
  mixSeeds(career.seed, career.round + 1)

export const careerLevel = (career: Pick<Career, "round">): Level =>
  careerLevels[Math.min(career.round, careerLevels.length - 1)]!

const nonKings = (squad: ReadonlyArray<Piece>): ReadonlyArray<Piece> =>
  squad.filter((piece) => piece.kind !== "King")

const forwardAnchorFor = (
  squad: ReadonlyArray<Piece>,
  piece: Piece
): Tile | undefined => {
  const taken = new Set(
    squad
      .filter((other) => other.id !== piece.id)
      .map(({ anchor }) => `${anchor.x},${anchor.y}`)
  )
  const centre = { x: CENTRE_X, y: CENTRE_Y }
  const fx = forward(piece.side)
  for (const steps of [2, 1]) {
    const tile = { x: piece.anchor.x + fx * steps, y: piece.anchor.y }
    if (
      onBoard(tile.x, tile.y) && progress(piece.side, tile.x) < 1 &&
      !sameTile(tile, centre) && !taken.has(`${tile.x},${tile.y}`)
    ) return tile
  }
  return undefined
}

export const eligibleTargets = (
  squad: ReadonlyArray<Piece>,
  upgrade: Upgrade
): ReadonlyArray<Piece> => {
  const pieces = nonKings(squad)
  switch (upgrade._tag) {
    case "ExtraPawn":
    case "ExtraOrder":
    case "Substitution":
      return []
    case "Ability":
      return squad.filter((piece) => !hasAbility(piece, upgrade.ability))
    case "ExtraRange": {
      const key = rangeKeys[upgrade.range]
      return squad.filter((piece) => piece.ranges[key] < RANGE_CAP)
    }
    case "Dribbler":
      return squad.filter((piece) =>
        !hasAbility(piece, "Dribbler") && !hasAbility(piece, "Garrincha")
      )
    case "Garrincha":
      return squad.filter((piece) =>
        hasAbility(piece, "Dribbler") && !hasAbility(piece, "Garrincha")
      )
    case "CannonShot":
      return squad.filter((piece) => piece.ranges.shot < MAX_SHOT_RANGE)
    case "KeeperReach":
      return squad.filter((piece) =>
        piece.kind === "King" && !hasAbility(piece, "KeeperReach")
      )
    case "Tireless":
      return squad.filter((piece) => !hasAbility(piece, "Tireless"))
    case "Captain":
      return squad.some((piece) => hasAbility(piece, "Captain"))
        ? []
        : squad
    case "PromotionPath":
      return squad.filter((piece) =>
        piece.kinds.includes("Pawn") &&
        forwardAnchorFor(squad, piece) !== undefined
      )
    case "LongPasser":
      return squad.filter((piece) =>
        piece.kind === "King" && !hasAbility(piece, "LongPasser")
      )
    case "Replace": {
      const kind = upgrade.kind
      if (kind === "Random") return pieces
      return pieces.filter((piece) =>
        piece.kind !== kind || piece.kinds.length > 1
      )
    }
    case "Merge": {
      const kind = upgrade.kind
      if (kind === "Random") {
        return pieces.filter((piece) =>
          UpgradableKind.literals.some((other) => !piece.kinds.includes(other))
        )
      }
      return pieces.filter((piece) => !piece.kinds.includes(kind))
    }
  }
}

const anchorFor = (
  squad: ReadonlyArray<Piece>,
  side: Side
): { readonly x: number; readonly y: number } | undefined => {
  const taken = new Set(squad.map(({ anchor }) => `${anchor.x},${anchor.y}`))
  const centre = { x: CENTRE_X, y: CENTRE_Y }
  const home = { x: side === "Ivory" ? 3 : 11, y: CENTRE_Y }
  return [...tiles]
    .filter((tile) =>
      progress(side, tile.x) <= 0.5 && !sameTile(tile, centre) &&
      !taken.has(`${tile.x},${tile.y}`)
    )
    .sort((a, b) => distance(a, home) - distance(b, home))[0]
}

const sideOf = (squad: ReadonlyArray<Piece>): Side =>
  squad[0]?.side ?? "Ivory"

const pawnNames = ["Pip", "Wren", "Jory", "Mabel", "Toby", "Nell", "Bram", "Ada"]

export const validUpgrade = (
  career: Pick<Career, "squad" | "orders" | "substitution">,
  upgrade: Upgrade
): boolean => {
  if (upgrade._tag === "ExtraPawn") {
    return anchorFor(career.squad, sideOf(career.squad)) !== undefined
  }
  if (upgrade._tag === "ExtraOrder") {
    return career.orders < MAX_EXTRA_ORDERS
  }
  if (upgrade._tag === "Substitution") return !career.substitution
  return eligibleTargets(career.squad, upgrade).length > 0
}

const allUpgrades = (): ReadonlyArray<Upgrade> => [
  Upgrade.ExtraPawn(),
  ...basicAbilities.map((ability) => Upgrade.Ability({ ability })),
  ...RangeName.literals.map((range) => Upgrade.ExtraRange({ range })),
  ...TargetChoice.literals.flatMap((target) =>
    KindChoice.literals.map((kind) => Upgrade.Replace({ target, kind }))
  ),
  ...TargetChoice.literals.flatMap((target) =>
    KindChoice.literals.map((kind) => Upgrade.Merge({ target, kind }))
  ),
  Upgrade.ExtraOrder(),
  Upgrade.Dribbler(),
  Upgrade.Garrincha(),
  Upgrade.CannonShot(),
  Upgrade.KeeperReach(),
  Upgrade.Substitution(),
  Upgrade.Tireless(),
  Upgrade.Captain(),
  Upgrade.PromotionPath(),
  Upgrade.LongPasser()
]

export const upgradeOptions = (
  career: Pick<
    Career,
    "seed" | "squad" | "orders" | "substitution" | "rerolls" | "extraDraft"
  >,
  completedRound: number
): ReadonlyArray<Upgrade> => {
  const random = seededRandom(
    mixSeeds(career.seed, completedRound, career.rerolls, 0x51ed)
  )
  const pool = allUpgrades().filter((upgrade) =>
    validUpgrade(career, upgrade)
  )
  const picked: Array<Upgrade> = []
  const size = career.extraDraft ? DRAFT_SIZE + 1 : DRAFT_SIZE
  while (picked.length < size && pool.length > 0) {
    const index = Math.floor(random() * pool.length)
    picked.push(pool.splice(index, 1)[0]!)
  }
  return picked
}

export interface UpgradeApplied {
  readonly squad: ReadonlyArray<Piece>
  readonly orders: number
  readonly substitution: boolean
  readonly summary: string
}

const replacePiece = (
  squad: ReadonlyArray<Piece>,
  next: Piece
): ReadonlyArray<Piece> =>
  squad.map((piece) => piece.id === next.id ? next : piece)

const bestStats = (a: Piece["stats"], b: Piece["stats"]): Piece["stats"] => ({
  pass: Math.max(a.pass, b.pass),
  shot: Math.max(a.shot, b.shot),
  defence: Math.max(a.defence, b.defence)
})

const kindPhrase = (kind: KindChoice): string =>
  kind === "Random" ? "a random piece" : `a ${kind}`

export const upgradeTitle = (upgrade: Upgrade): string => {
  switch (upgrade._tag) {
    case "ExtraPawn":
      return "Extra pawn"
    case "Ability":
      return abilityNames[upgrade.ability]
    case "ExtraRange":
      return `Extra ${rangeNames[upgrade.range]}`
    case "Replace":
      return `Replace ${
        upgrade.target === "Chosen" ? "a piece" : "a random piece"
      } with ${kindPhrase(upgrade.kind)}`
    case "Merge":
      return `Merge ${
        upgrade.target === "Chosen" ? "a piece" : "a random piece"
      } with ${kindPhrase(upgrade.kind)}`
    case "ExtraOrder":
      return "Extra order"
    case "Dribbler":
      return "Dribbler"
    case "Garrincha":
      return "Garrincha"
    case "CannonShot":
      return "Cannon shot"
    case "KeeperReach":
      return "Keeper's reach"
    case "Substitution":
      return "Substitution"
    case "Tireless":
      return "Tireless"
    case "Captain":
      return "Captain's armband"
    case "PromotionPath":
      return "Promotion path"
    case "LongPasser":
      return "Long passer"
  }
}

export const upgradeText = (upgrade: Upgrade): string => {
  switch (upgrade._tag) {
    case "ExtraPawn":
      return "Add a Pawn to your squad."
    case "Ability":
      return `Choose a piece. ${abilityTexts[upgrade.ability]}`
    case "ExtraRange":
      return `Choose a piece. Its ${rangeNames[upgrade.range]} grows by one square.`
    case "Replace":
      return upgrade.target === "Chosen"
        ? `Choose a piece. It becomes ${kindPhrase(upgrade.kind)}.`
        : `One of your pieces becomes ${kindPhrase(upgrade.kind)}.`
    case "Merge":
      return upgrade.target === "Chosen"
        ? `Choose a piece. It gains all the moves of ${kindPhrase(upgrade.kind)}.`
        : `One of your pieces gains all the moves of ${kindPhrase(upgrade.kind)}.`
    case "ExtraOrder":
      return "Your side gets one extra order every turn."
    case "Dribbler":
      return "Choose a piece. It dodges the first tackle of a match."
    case "Garrincha":
      return "Choose a piece with Dribbler. It dodges the first tackle each turn instead."
    case "CannonShot":
      return "Choose a piece. Its shots reach two squares further."
    case "KeeperReach":
      return "The King saves with a higher floor and guards one square further."
    case "Substitution":
      return "Swap two of your pieces' positions once each match."
    case "Tireless":
      return "Choose a piece. It can make one extra tackle each turn."
    case "Captain":
      return "Choose a piece. Once each turn, pieces within two squares can move again, and the orders their runs cost come back."
    case "PromotionPath":
      return "Choose a Pawn. It starts closer to the far line."
    case "LongPasser":
      return "The King replaces their random clearance with an aimed pass to any square within two squares of the halfway line."
  }
}

export interface OpponentSetup {
  readonly squad: ReadonlyArray<Piece>
  readonly orders: number
  readonly upgrades: ReadonlyArray<Upgrade>
}

/** Chess's own values, to tell a better piece from a worse one. */
const worth: Record<Kind, number> = {
  King: 0,
  Pawn: 1,
  Knight: 3,
  Bishop: 3,
  Rook: 5,
  Queen: 9
}

const worthOf = (squad: ReadonlyArray<Piece>): number =>
  squad.flatMap(({ kinds }) => kinds)
    .reduce((total, kind) => total + worth[kind], 0)

export interface GrownOpponent {
  readonly state: Career
  readonly steps: ReadonlyArray<{
    readonly state: Career
    readonly upgrade: Upgrade
  }>
}

/**
 * Adds `count` random upgrades to a squad, the way a career opponent does. A
 * replacement that would leave the squad with a worse piece is drawn again.
 */
export const growOpponent = (
  start: Career,
  count: number,
  random: () => number
): GrownOpponent => {
  let state = start
  const steps: Array<{ readonly state: Career; readonly upgrade: Upgrade }> =
    []
  for (let level = 0; level < count; level++) {
    state = { ...state, round: level }
    const before = worthOf(state.squad)
    let pool = allUpgrades().filter((upgrade) =>
      upgrade._tag !== "Substitution" && validUpgrade(state, upgrade)
    )
    while (pool.length > 0) {
      const upgrade = pickRandom(pool, random)!
      const targets = eligibleTargets(state.squad, upgrade)
      const chosenId = upgradeNeedsTarget(upgrade)
        ? pickRandom(targets, random)?.id ?? null
        : null
      const applied = applyUpgrade(state, upgrade, chosenId)
      if (worthOf(applied.squad) < before) {
        pool = pool.filter((other) => other !== upgrade)
        continue
      }
      state = {
        ...state,
        squad: applied.squad,
        orders: applied.orders,
        substitution: applied.substitution
      }
      steps.push({ state, upgrade })
      break
    }
  }
  return { state, steps }
}

/**
 * The squad a career opponent brings: one random upgrade for every stage
 * cleared.
 */
export const opponentSetup = (
  career: Pick<Career, "seed" | "pace" | "round">,
  side: Side = "Ebony"
): OpponentSetup => {
  const random = seededRandom(mixSeeds(career.seed, 0x0bb0))
  const grown = growOpponent(
    emptyCareer({ seed: career.seed, pace: career.pace, side }),
    career.round,
    random
  )
  return {
    squad: grown.state.squad,
    orders: grown.state.orders,
    upgrades: grown.steps.map(({ upgrade }) => upgrade)
  }
}

export const upgradeNeedsTarget = (upgrade: Upgrade): boolean =>
  upgrade._tag === "Ability" || upgrade._tag === "ExtraRange" ||
  upgrade._tag === "Dribbler" || upgrade._tag === "Garrincha" ||
  upgrade._tag === "CannonShot" || upgrade._tag === "KeeperReach" ||
  upgrade._tag === "Tireless" || upgrade._tag === "Captain" ||
  upgrade._tag === "PromotionPath" || upgrade._tag === "LongPasser" ||
  ((upgrade._tag === "Replace" || upgrade._tag === "Merge") &&
    upgrade.target === "Chosen")

const resolvePartnerKind = (
  choice: KindChoice,
  target: Piece,
  random: () => number
): UpgradableKind => {
  if (choice !== "Random") return choice
  const missing = UpgradableKind.literals.filter((kind) =>
    !target.kinds.includes(kind)
  )
  return pickRandom(missing, random) ??
    pickRandom(
      UpgradableKind.literals.filter((kind) => kind !== target.kind),
      random
    ) ??
    "Pawn"
}

export const applyUpgrade = (
  career: Career,
  upgrade: Upgrade,
  chosenId: string | null
): UpgradeApplied => {
  const random = seededRandom(mixSeeds(career.seed, career.round, 0x9e37))
  const squad = career.squad
  const team = {
    orders: career.orders,
    substitution: career.substitution
  }
  const noChange: UpgradeApplied = {
    squad,
    ...team,
    summary: "Nothing changed."
  }

  switch (upgrade._tag) {
    case "ExtraPawn": {
      const anchor = anchorFor(squad, sideOf(squad))
      if (anchor === undefined) return noChange
      const side = sideOf(squad)
      const count = squad.filter((piece) =>
        piece.id.startsWith(`${side}/extra-`)
      ).length
      const name = pawnNames[count % pawnNames.length]!
      const pawn: Piece = {
        id: `${side}/extra-${count + 1}`,
        name,
        side,
        kind: "Pawn",
        kinds: ["Pawn"],
        stats: profiles.Pawn.stats,
        abilities: [],
        ranges: NO_RANGES,
        tile: anchor,
        anchor,
        ran: false,
        ranAgain: false,
        played: false,
        playedAgain: false,
        dodgeUsed: false,
        tackledExtra: false,
        captainUsed: false,
        downUntil: 0
      }
      return {
        squad: [...squad, pawn],
        ...team,
        summary: `${name} the Pawn joins your squad.`
      }
    }
    case "ExtraOrder":
      return {
        squad,
        orders: career.orders + 1,
        substitution: career.substitution,
        summary: "Your side gets one extra order every turn."
      }
    case "Substitution":
      return {
        squad,
        orders: career.orders,
        substitution: true,
        summary: "A substitution is available once each match."
      }
    case "Ability": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, upgrade.ability]
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} learns ${abilityNames[upgrade.ability]}.`
      }
    }
    case "ExtraRange": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const key = rangeKeys[upgrade.range]
      const next: Piece = {
        ...target,
        ranges: { ...target.ranges, [key]: target.ranges[key] + 1 }
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} gains one square of ${rangeNames[upgrade.range]}.`
      }
    }
    case "Dribbler": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, "Dribbler"]
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} learns to dodge the first tackle of a match.`
      }
    }
    case "Garrincha": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: target.abilities.map((ability) =>
          ability === "Dribbler" ? "Garrincha" : ability
        )
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} becomes Garrincha and dodges the first tackle each turn.`
      }
    }
    case "CannonShot": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        ranges: { ...target.ranges, shot: target.ranges.shot + 2 }
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name}'s shots reach two squares further.`
      }
    }
    case "KeeperReach": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, "KeeperReach"],
        ranges: { ...target.ranges, tackle: target.ranges.tackle + 1 }
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} saves with a higher floor and guards one square further.`
      }
    }
    case "Tireless": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, "Tireless"]
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} can make one extra tackle each turn.`
      }
    }
    case "Captain": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, "Captain"]
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} takes the armband and can rally nearby pieces once each turn.`
      }
    }
    case "PromotionPath": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const anchor = forwardAnchorFor(squad, target)
      if (anchor === undefined) return noChange
      const next: Piece = { ...target, anchor, tile: anchor }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} starts closer to the far line.`
      }
    }
    case "LongPasser": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = eligible.find((piece) => piece.id === chosenId)
      if (target === undefined) return noChange
      const next: Piece = {
        ...target,
        abilities: [...target.abilities, "LongPasser"]
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} can now aim their clearance with a long pass.`
      }
    }
    case "Replace": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = upgrade.target === "Chosen"
        ? eligible.find((piece) => piece.id === chosenId)
        : pickRandom(eligible, random)
      if (target === undefined) return noChange
      const nextKind = upgrade.kind === "Random"
        ? pickRandom(
          UpgradableKind.literals.filter((kind) => kind !== target.kind),
          random
        ) ?? "Pawn"
        : upgrade.kind
      const next: Piece = {
        ...target,
        kind: nextKind,
        kinds: [nextKind],
        stats: profiles[nextKind].stats
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary: `${target.name} is replaced by a ${nextKind}.`
      }
    }
    case "Merge": {
      const eligible = eligibleTargets(squad, upgrade)
      const target = upgrade.target === "Chosen"
        ? eligible.find((piece) => piece.id === chosenId)
        : pickRandom(eligible, random)
      if (target === undefined) return noChange
      const partner = resolvePartnerKind(upgrade.kind, target, random)
      const next: Piece = {
        ...target,
        kinds: [...target.kinds, partner],
        stats: bestStats(target.stats, profiles[partner].stats)
      }
      return {
        squad: replacePiece(squad, next),
        ...team,
        summary:
          `${target.name} merges with a ${partner}: it now has the moves of ${
            next.kinds.join(" and ")
          }.`
      }
    }
  }
}
