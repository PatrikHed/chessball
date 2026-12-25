import { Schema } from "effect"
import type { Side } from "./Board.ts"
import {
  applyUpgrade,
  emptyCareer,
  growOpponent,
  Upgrade
} from "./Career.ts"
import type { Match, Pace } from "./Match.ts"
import type { Kind, Piece } from "./Piece.ts"
import { mixSeeds, seededRandom } from "./Random.ts"
import type { Level, Style } from "./Rival.ts"
import { type MatchEvent, pieceById } from "./Rules.ts"

export const RivalMoment = Schema.Literals([
  "Greeting",
  "GoalFor",
  "GoalAgainst",
  "Denied",
  "Wasteful",
  "HalfTimeAhead",
  "HalfTimeBehind",
  "HalfTimeLevel",
  "FullTimeWon",
  "FullTimeLost",
  "FullTimeLevel",
  "ShootoutWon",
  "ShootoutLost"
])
export type RivalMoment = typeof RivalMoment.Type

export const ManagerId = Schema.Literals([
  "GretaHolm",
  "PimOkafor",
  "BastianRook",
  "MirelaVoss",
  "IvoKestrel",
  "CatoVale",
  "SableQuill",
  "OdileVane"
])
export type ManagerId = typeof ManagerId.Type

export interface Signature {
  readonly upgrade: Upgrade
  readonly target: (squad: ReadonlyArray<Piece>) => string | null
}

export interface Manager {
  readonly id: ManagerId
  readonly name: string
  readonly shortName: string
  readonly moniker: string
  readonly club: string
  readonly level: Level
  readonly crest: string
  readonly colour: string
  readonly quote: string
  readonly report: string
  readonly strengths: ReadonlyArray<string>
  readonly edge: string
  readonly style: Style
  readonly signature: Signature | null
  readonly lines: Record<RivalMoment, string>
}

const aimedAt = (kind: Kind): ((squad: ReadonlyArray<Piece>) => string | null) =>
  (squad) => squad.find((piece) => piece.kind === kind)?.id ?? null

const noTarget = (): null => null

export const managers: ReadonlyArray<Manager> = [
  {
    id: "GretaHolm",
    name: "Greta Holm",
    shortName: "Holm",
    moniker: "The Caretaker",
    club: "Holm House",
    level: "Amateur",
    crest: "GH",
    colour: "#8fcfb8",
    quote: "Nothing clever. Everyone behind the ball, and nobody panics.",
    report:
      "Greta packs her own half, clears her lines early and never overcommits. She will not score many, but she will not make it easy either.",
    strengths: ["Deep block", "Early clearances"],
    edge: "Be patient. Move her pieces around and a gap will open.",
    style: {
      risk: 1.55,
      shape: 1.7,
      cover: 2,
      press: 0.85,
      threat: 0.65,
      openings: 0.7,
      upfield: 0.85
    },
    signature: {
      upgrade: Upgrade.LongPasser(),
      target: aimedAt("King")
    },
    lines: {
      Greeting: "Welcome. I've made sure everything is tidy at the back.",
      GoalFor: "Well, that was unexpected. I'll take it.",
      GoalAgainst: "Saw that coming. Everyone back, please.",
      Denied: "All that work and nothing to show for it.",
      Wasteful: "We don't get many of those. Make it count.",
      HalfTimeAhead: "A clean sheet is still on. Keep it tidy.",
      HalfTimeBehind: "No need to panic. Stick to the plan.",
      HalfTimeLevel: "Level, and nicely organised. Same again.",
      FullTimeWon: "Everything in its place. Good game.",
      FullTimeLost: "Ah. I'll tidy up and go again.",
      FullTimeLevel: "A tidy draw. Now for the lottery.",
      ShootoutWon: "Even the penalties went to plan.",
      ShootoutLost: "Well. I'll sweep that one under the rug."
    }
  },
  {
    id: "PimOkafor",
    name: "Pim Okafor",
    shortName: "Okafor",
    moniker: "The Showman",
    club: "Okafor City",
    level: "Amateur",
    crest: "PO",
    colour: "#ffb454",
    quote: "Why walk it in when you can shoot from there?",
    report:
      "Pim shoots from anywhere and sends his pieces hunting after the ball. There is no patient build-up and no quiet moment: just quick passes, hard tackles and chances at both ends.",
    strengths: ["Shoots on sight", "Hunts the ball everywhere"],
    edge:
      "Don't let him drag you into a track meet. Keep your shape and take the chances his hustle leaves behind.",
    style: {
      threat: 1.85,
      openings: 1.25,
      risk: 0.4,
      cover: 0.45,
      shape: 0.45,
      press: 1.15
    },
    signature: {
      upgrade: Upgrade.CannonShot(),
      target: aimedAt("Queen")
    },
    lines: {
      Greeting: "Hope you came for goals, because I only know one way.",
      GoalFor: "That's what I'm talking about! Frame it!",
      GoalAgainst: "So what if they scored? We'll score two.",
      Denied: "Off the bar? The crowd loved it anyway!",
      Wasteful: "Unlucky! Shoot again, and again!",
      HalfTimeAhead: "More of the same! Maybe even aim this time.",
      HalfTimeBehind: "Relax. It's just defence. We'll outscore them.",
      HalfTimeLevel: "Level? Boring. Let's make it a classic.",
      FullTimeWon: "A thriller, and the right ending. Book my interview.",
      FullTimeLost: "No fireworks tonight. I'll go practice my step-overs.",
      FullTimeLevel: "A classic! Nerves of steel time now.",
      ShootoutWon: "Cool as you like. The crowd loved that.",
      ShootoutLost: "Missed? Me? Don't put that in the papers."
    }
  },
  {
    id: "BastianRook",
    name: "Bastian Rook",
    shortName: "Rook",
    moniker: "The Fox",
    club: "Rookwood",
    level: "Professional",
    crest: "BR",
    colour: "#c39bff",
    quote: "You go ahead and have the ball. I'll wait.",
    report:
      "Bastian sits deep, keeps his shape and lets you push pieces forward, then breaks at speed the moment he wins the ball. He concedes few chances and needs only a couple of passes to make one of his own.",
    strengths: ["Deep, compact block", "Fast, direct breaks"],
    edge:
      "Be patient and keep a piece at home. He struggles to break down a side that doesn't overcommit.",
    style: {
      cover: 2.1,
      shape: 1.3,
      press: 0.55,
      openings: 1.8,
      threat: 1.4,
      risk: 0.75,
      upfield: 1.2,
      unmarked: 1.4,
      possession: 0.8
    },
    signature: {
      upgrade: Upgrade.ExtraRange({ range: "Move" }),
      target: aimedAt("Queen")
    },
    lines: {
      Greeting: "Go on then. Bring the ball. I'll be right here.",
      GoalFor: "Textbook. They never saw the trap close.",
      GoalAgainst: "Walked right into that one. Patience.",
      Denied: "Go on, keep pushing. You're doing my job for me.",
      Wasteful: "We had them where we wanted them. Bury it!",
      HalfTimeAhead: "Exactly as planned. They'll come out now, and we'll be waiting.",
      HalfTimeBehind: "They took the bait. Time to spring it.",
      HalfTimeLevel: "A quiet first half. The second one is ours.",
      FullTimeWon: "The oldest trick in the book. Works every time.",
      FullTimeLost: "You didn't take the bait. Well played.",
      FullTimeLevel: "A stand-off. Now it's a lottery.",
      ShootoutWon: "Even the shootout was a trap.",
      ShootoutLost: "Outfoxed at the last. I'll remember that."
    }
  },
  {
    id: "MirelaVoss",
    name: "Mirela Voss",
    shortName: "Voss",
    moniker: "The Iron Wall",
    club: "Voss Bastion",
    level: "Professional",
    crest: "MV",
    colour: "#93adff",
    quote: "A clean sheet is a work of art.",
    report:
      "Mirela sets two ranks of cover in front of goal and builds with patient, careful passing. She rarely gives the ball away, and her side grinds out chance after chance while staying tight at the back.",
    strengths: ["Two ranks of cover", "Patient, relentless build-up"],
    edge:
      "Strike early and directly before her block is set. Once she finds her rhythm, she is hard to knock off course.",
    style: {
      cover: 2.15,
      shape: 1.9,
      press: 1.35,
      risk: 1.45,
      threat: 0.72,
      openings: 0.8,
      dodge: 1.8,
      unmarked: 1.2
    },
    signature: {
      upgrade: Upgrade.KeeperReach(),
      target: aimedAt("King")
    },
    lines: {
      Greeting: "I hope you brought a plan. You won't get through mine.",
      GoalFor: "Even my defenders score. Imagine that.",
      GoalAgainst: "A crack. I do not permit cracks.",
      Denied: "Again? You could try all night and it wouldn't matter.",
      Wasteful: "We do not waste gifts. Keep it tight.",
      HalfTimeAhead: "One goal is enough. Now make the wall higher.",
      HalfTimeBehind: "Unacceptable. Nobody moves out of position.",
      HalfTimeLevel: "Nil-nil. Beautiful. Keep it that way.",
      FullTimeWon: "A clean sheet and the win. Perfect.",
      FullTimeLost: "A blemish on a fine piece of defending. I'll fix it.",
      FullTimeLevel: "Nil-nil is football at its purest. Penalties, then.",
      ShootoutWon: "The wall holds, even from the spot.",
      ShootoutLost: "It will not happen again."
    }
  },
  {
    id: "IvoKestrel",
    name: "Ivo Kestrel",
    shortName: "Kestrel",
    moniker: "The Storm",
    club: "Kestrel Rangers",
    level: "Professional",
    crest: "IK",
    colour: "#4fd6ca",
    quote: "Give them no time, no space, and no excuses.",
    report:
      "Ivo's pieces hunt the ball all over the pitch and turn every recovery into an attack. It's suffocating, until someone passes through the storm and finds open grass behind it.",
    strengths: ["Presses everywhere", "Fast, direct attacks"],
    edge:
      "Beat the press with two quick passes, then attack the space he leaves behind.",
    style: {
      press: 1.75,
      upfield: 1.12,
      openings: 1.25,
      risk: 0.7,
      cover: 0.6,
      shape: 0.65,
      threat: 1.05,
      dodge: 1.4
    },
    signature: {
      upgrade: Upgrade.Tireless(),
      target: aimedAt("Rook")
    },
    lines: {
      Greeting: "I hope your pieces can pass under pressure. They won't have long.",
      GoalFor: "YES! Turnover, surge, goal. That's the storm!",
      GoalAgainst: "We let them breathe once. Once! Go again!",
      Denied: "Keep knocking! They can't hold this forever!",
      Wasteful: "We press for that and you blaze it wide? Again!",
      HalfTimeAhead: "We're blowing them away. Push higher!",
      HalfTimeBehind: "Then we press harder. No excuses.",
      HalfTimeLevel: "Good. They're rattled. Now break them.",
      FullTimeWon: "They couldn't weather it. Nobody can.",
      FullTimeLost: "They found a calm patch. It won't happen twice.",
      FullTimeLevel: "We ran them ragged. Now we finish it.",
      ShootoutWon: "Thunder from the spot!",
      ShootoutLost: "The storm blew itself out tonight."
    }
  },
  {
    id: "CatoVale",
    name: "Cato Vale",
    shortName: "Vale",
    moniker: "The Firebrand",
    club: "Vale Athletic",
    level: "Grandmaster",
    crest: "CV",
    colour: "#ff7d5c",
    quote: "Why defend a lead when you can double it?",
    report:
      "Cato sends everyone haring forward and takes risks other managers wouldn't dream of. His side wins the ball high and attacks in a flash, leaving its keeper badly exposed. Matches against him are rarely dull.",
    strengths: ["Throws pieces forward", "Takes wild risks"],
    edge:
      "Ride out the storm, keep a piece at home and punish the gaps he leaves.",
    style: {
      threat: 1.15,
      openings: 0.85,
      risk: 0.35,
      cover: 0.6,
      shape: 0.6,
      press: 1.5,
      upfield: 1.25,
      dodge: 1.5
    },
    signature: {
      upgrade: Upgrade.Captain(),
      target: aimedAt("Queen")
    },
    lines: {
      Greeting: "Let's make this a proper football match. Goals or nothing!",
      GoalFor: "THAT'S IT! More! I want more!",
      GoalAgainst: "Good! Now we score three.",
      Denied: "Ooh! So close! Go again, straight at them!",
      Wasteful: "What was that?! Shoot it like you mean it!",
      HalfTimeAhead: "One isn't enough. Let's get four!",
      HalfTimeBehind: "Perfect. Nobody expects a comeback from this far back.",
      HalfTimeLevel: "Now we're talking. Hold on to your seat.",
      FullTimeWon: "That, my friend, was entertainment!",
      FullTimeLost: "We had fireworks. You had the win. Annoying.",
      FullTimeLevel: "Level? After all that? All right, penalties it is!",
      ShootoutWon: "Boom! What a finish!",
      ShootoutLost: "The fireworks fizzled. Next time, more shots!"
    }
  },
  {
    id: "SableQuill",
    name: "Sable Quill",
    shortName: "Quill",
    moniker: "The Trap",
    club: "Quill & Co.",
    level: "Grandmaster",
    crest: "SQ",
    colour: "#f495b5",
    quote: "Every move you make is a question. I already have the answer.",
    report:
      "Sable gives ground on purpose, closes the passing lanes and pounces the moment your shape slips. She is patient, precise and ruthless in transition.",
    strengths: ["Closes passing lanes", "Ruthless on the break"],
    edge:
      "Stay patient, keep possession and don't force the ball forward. She thrives on your mistakes.",
    style: {
      cover: 1.6,
      press: 1.25,
      openings: 1.4,
      threat: 1.15,
      risk: 0.95,
      shape: 1.25,
      unmarked: 1.2,
      upfield: 1.05
    },
    signature: {
      upgrade: Upgrade.Ability({ ability: "SideStep" }),
      target: aimedAt("Queen")
    },
    lines: {
      Greeting: "Do take your time choosing a move. I have already seen it.",
      GoalFor: "And you walked into it anyway. How sporting.",
      GoalAgainst: "A loose thread. I'll pull it tight.",
      Denied: "No. I don't think so.",
      Wasteful: "Sloppy. I expect better from my own pieces.",
      HalfTimeAhead: "Exactly the game I expected. Shall we continue?",
      HalfTimeBehind: "A temporary arrangement. I am fond of quiet second halves.",
      HalfTimeLevel: "You are holding your breath. I can tell.",
      FullTimeWon: "The trap closes. Thank you for playing.",
      FullTimeLost: "You saw through it. I rather enjoyed that.",
      FullTimeLevel: "Neither of us blinked. Very well, penalties.",
      ShootoutWon: "I knew where you'd put it.",
      ShootoutLost: "A rare misreading. You earned that one."
    }
  },
  {
    id: "OdileVane",
    name: "Odile Vane",
    shortName: "Vane",
    moniker: "The Maestro",
    club: "Vane Conservatory",
    level: "Grandmaster",
    crest: "OV",
    colour: "#ffcc3d",
    quote: "I don't play the ball. I play the whole board.",
    report:
      "Odile sees the whole turn before it begins. Her pieces hold perfect shape, probe for openings, and only take the chances that are truly there. There is no trick to beat her, only better chess.",
    strengths: ["Perfect shape", "Sees the whole turn"],
    edge:
      "Give her nothing cheap and take every half-chance. She rarely offers a second one.",
    style: {
      shape: 1.45,
      openings: 1.15,
      unmarked: 1.15,
      threat: 1.04,
      risk: 0.94,
      press: 1.05,
      cover: 1.08,
      dodge: 1.15,
      upfield: 1.02
    },
    signature: {
      upgrade: Upgrade.ExtraOrder(),
      target: noTarget
    },
    lines: {
      Greeting: "Sit down. Let's see how many moves you can see ahead.",
      GoalFor: "The position was winning. The goal was merely paperwork.",
      GoalAgainst: "A flaw I will examine at the interval.",
      Denied: "Predictable. I had already covered that square.",
      Wasteful: "Careless. That chance will not come again.",
      HalfTimeAhead: "The initiative is mine. I intend to keep it.",
      HalfTimeBehind: "Interesting. I have recalculated.",
      HalfTimeLevel: "A balanced position. I prefer balanced positions.",
      FullTimeWon: "A complete game. Thank you.",
      FullTimeLost: "You outplayed me. I will study this one.",
      FullTimeLevel: "The board is level. Now nobody can hide.",
      ShootoutWon: "All according to the calculation.",
      ShootoutLost: "I miscalculated. Once."
    }
  }
]

const byId: Record<ManagerId, Manager> = Object.fromEntries(
  managers.map((manager) => [manager.id, manager])
) as Record<ManagerId, Manager>

export const managerOf = (id: ManagerId): Manager => byId[id]

export const careerManagers: ReadonlyArray<ManagerId> = managers.map(
  (manager) => manager.id
)

export const careerManager = (round: number): ManagerId =>
  careerManagers[Math.min(Math.max(0, round), careerManagers.length - 1)]!

/** The manager waiting in a given round of a run. The gauntlet order is fixed. */
export const managerFor = (_seed: number, round: number): Manager =>
  managerOf(careerManager(round))

export interface RivalSetup {
  readonly manager: Manager
  readonly squad: ReadonlyArray<Piece>
  readonly orders: number
  /** Every upgrade still in play this round. */
  readonly upgrades: ReadonlyArray<Upgrade>
  /** The manager's signature move, when it survived scouting. */
  readonly signature: Upgrade | null
  /** What your scouting report took away this round. */
  readonly neutralised: Upgrade | null
}

interface BuiltRival {
  readonly squad: ReadonlyArray<Piece>
  readonly orders: number
  readonly upgrades: ReadonlyArray<Upgrade>
  readonly signature: Upgrade | null
  readonly neutralised: Upgrade | null
}

const buildRival = (
  career: { readonly seed: number; readonly pace: Pace; readonly round: number },
  side: Side,
  manager: Manager,
  dropLast: boolean
): BuiltRival => {
  const random = seededRandom(mixSeeds(career.seed, 0x0bb0, 0x51a7))
  const fresh = emptyCareer({ seed: career.seed, pace: career.pace, side })
  const steps: Array<{ readonly state: typeof fresh; readonly upgrade: Upgrade }> =
    []
  let state = fresh
  const signature = career.round >= 1 ? manager.signature : null
  if (signature !== null) {
    const applied = applyUpgrade(
      state,
      signature.upgrade,
      signature.target(state.squad)
    )
    state = {
      ...state,
      squad: applied.squad,
      orders: applied.orders,
      substitution: applied.substitution
    }
    steps.push({ state, upgrade: signature.upgrade })
  }
  const grown = growOpponent(
    state,
    career.round - (signature === null ? 0 : 1),
    random
  )
  steps.push(...grown.steps)
  const dropped = dropLast && steps.length > 0 ? steps.pop()! : undefined
  const settled = steps.at(-1)?.state ?? fresh
  const upgrades = steps.map(({ upgrade }) => upgrade)
  return {
    squad: settled.squad,
    orders: settled.orders,
    upgrades,
    signature: signature !== null && upgrades[0] === signature.upgrade
      ? signature.upgrade
      : null,
    neutralised: dropped?.upgrade ?? null
  }
}

/**
 * The opponent a career round actually faces: its manager, the manager's
 * signature move, and one random upgrade for each earlier round cleared.
 */
export const rivalSetup = (
  career: {
    readonly seed: number
    readonly pace: Pace
    readonly round: number
    readonly blocked?: boolean
  },
  side: Side = "Ebony"
): RivalSetup => {
  const manager = managerFor(career.seed, career.round)
  const full = buildRival(career, side, manager, false)
  const trimmed = career.blocked === true && full.upgrades.length > 0
    ? buildRival(career, side, manager, true)
    : null
  return {
    manager,
    squad: (trimmed ?? full).squad,
    orders: (trimmed ?? full).orders,
    upgrades: (trimmed ?? full).upgrades,
    signature: (trimmed ?? full).signature,
    neutralised: trimmed?.neutralised ?? null
  }
}

/** What other upgrades a rival brings beyond a signature move. */
export const rivalExtras = (setup: RivalSetup): ReadonlyArray<Upgrade> =>
  setup.signature === null ? setup.upgrades : setup.upgrades.slice(1)

const sideOfShooter = (
  match: Match,
  event: MatchEvent
): Side | undefined => {
  switch (event._tag) {
    case "Saved":
    case "Blocked":
      return pieceById(match, event.on)?.side
    case "MissedTarget":
      return pieceById(match, event.by)?.side
    default:
      return undefined
  }
}

/** What the Ebony manager says about what the last order did. */
export const reactionFor = (
  match: Match,
  events: ReadonlyArray<MatchEvent>
): RivalMoment | null => {
  const scored = events.find((event) => event._tag === "Scored")
  if (scored !== undefined) {
    return scored.side === "Ebony" ? "GoalFor" : "GoalAgainst"
  }
  const [ivory, ebony] = [match.score.Ivory, match.score.Ebony]
  if (events.some((event) => event._tag === "ReachedHalfTime")) {
    return ebony > ivory
      ? "HalfTimeAhead"
      : ebony < ivory
      ? "HalfTimeBehind"
      : "HalfTimeLevel"
  }
  if (events.some((event) => event._tag === "ReachedFullTime")) {
    return ebony > ivory
      ? "FullTimeWon"
      : ebony < ivory
      ? "FullTimeLost"
      : "FullTimeLevel"
  }
  const decided = events.find((event) => event._tag === "PenaltiesDecided")
  if (decided !== undefined) {
    return decided.side === "Ebony" ? "ShootoutWon" : "ShootoutLost"
  }
  for (const event of events) {
    const shooter = sideOfShooter(match, event)
    if (shooter === "Ivory") return "Denied"
    if (shooter === "Ebony") return "Wasteful"
  }
  return null
}

export const lineFor = (manager: ManagerId, moment: RivalMoment): string =>
  managerOf(manager).lines[moment]
