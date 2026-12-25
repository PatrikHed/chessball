<img src="assets/icon.svg" width="64" height="64" alt="">

# Chess Ball

Football on a chessboard, played in turns. Eight chess pieces a side run, pass
and shoot along their own lines, and you command them the way you would a squad
in Fire Emblem: pick a piece, see what it can do and at what odds, then commit.

Play against eight named rival managers across three levels, or against a
friend, on one screen or online:
**[chessball.rutdal.se](https://chessball.rutdal.se)**

Each rival manager has a style of their own: Greta Holm parks the bus, Ivo
Kestrel presses everywhere, Mirela Voss builds a wall, Cato Vale throws everyone
forward. Every match opens with a scouting report, the manager reacts from the
dugout as it unfolds, and your head-to-head record against each of them is kept
in the browser. A quick match lets you pick any of the eight; the career is a
gauntlet through all of them, from The Caretaker to The Maestro.

In the **career** you meet each rival at **The touchline** before every match.
From round two, every manager brings a signature upgrade that fits their style
on top of one random upgrade for every stage you have cleared: Pim Okafor gives
his Queen Cannon shot, Mirela Voss gives her King Keeper's reach, Ivo Kestrel
makes his Rook Tireless, Cato Vale hands his Queen the armband, and so on. Read
their dossier and what they bring, then make one touchline decision from eight
dilemmas: a promise or a gamble with concrete effects such as an extra order or
a free substitution for one match, a draft reroll or extra draft card, a
permanent extra order paid for with a tired next match, or a scouting report
that cancels one of their upgrades. The scouted trick shows on their card
straight away.

Win a match to draft an upgrade (with one draft reroll per run to start), and
add an extra pawn or an extra order a turn, give a piece a side-step, back-step,
checkers jump, off-the-ball tackle, Dribbler/Garrincha dodge, Tireless tackling,
Cannon shot, Keeper's reach or Captain's armband rally, give the King Long
passer, unlock a substitution, move a Pawn closer to promotion, extend a
piece's range, let it act twice a turn, replace a piece, or merge two pieces'
moves into one. A loss ends the run; level matches are settled on penalties, and
progress is saved in the browser. When a run ends you see the rival who had the
last word, the road of every manager you faced on the way, and your top scorer,
assister, passer, tackler, interceptor and keeper. Completed runs and your
head-to-head record against every manager stay in the **club ledger** on the
set-up screen, so the next run has old scores to settle.

**Presentation: Broadcast** (the default) adds a matchday layer without changing
the rules: a line-up intro before kick-off, live lower-thirds for tackles, saves
and interceptions, a goal show with a replay board and confetti, a goal horn and
a crowd momentum bar that swings with goals, saves, tackles, interceptions and
dangerous attacks. Pick **Plain** for just the board and the commentary log.

To run it yourself:

```sh
bun install
bun run dev
```

## Rules

- **Score more goals in ninety minutes.** Every turn uses some of the clock. The
  goal is the three squares behind the other King.
- **Five orders a turn.** A run, a kick or a tackle is one order. Each piece can
  run once and kick once, in either order.
- **Run like a chess piece.** Only the Knight leaps. Running with the ball is
  one square shorter.
- **Pass where you can walk, plus the eight around you.** A Pawn passes like a
  Queen. Shots follow the piece's own lines, and a shot ends the turn. You can't
  pass back to your King.
- **Pieces guard the squares they capture on.** They tackle there, and may cut
  out passes that cross them.
- **One tackle a turn, and it always wins the ball.** The piece that wins it can
  pass or shoot straight away. Whoever loses it is out of the game until after
  their next turn.
- **A Pawn that reaches the far line** becomes a Queen for the rest of the match.
- **A King holding the ball** can clear it to a random empty square within two
  squares of the halfway line. The Long passer career upgrade replaces that with
  an aimed pass to a chosen square in the same band.
- **Level after ninety minutes?** Penalties decide it. Shooter and keeper each
  pick left, center or right; matching picks are saved, anything else is a goal.
  Five kicks each, then sudden death.

The same rules, with a chart for every piece, are under "How to play" in the game.

Click a piece and then a square, or drag the piece there. With a finger, tap or drag.
Click or tap an opponent to see where that piece can tackle after a run.

| Key | Does |
| --- | --- |
| Arrows, Enter | Move the cursor and choose |
| N | Next piece with something to do |
| P | Swap between running and passing into space |
| U | Undo, until dice are rolled |
| E | End the turn |
| M | Turn sound on or off |
| Esc | Let go of the piece |
| ? | How to play |

## Playing online

Pick "A friend online" and send the link. Nobody needs an account. The match starts
when your friend joins, and you kick off as Ivory. A rematch swaps who kicks off.

- **Thirty seconds a turn.** The turn ends by itself when they are up. Penalties work
  the same way, and a direction nobody picked is picked at random.
- **Two minutes to come back.** Lose the connection or reload the page, and the same
  link takes you back to your place. The turn clock keeps running meanwhile. After
  two minutes the match is lost.
- **Secret penalties.** Shooter and keeper pick at the same time, and neither sees
  the other's choice first.

## Code

| Path | Holds |
| --- | --- |
| `src/domain` | The game without a screen: board, pieces, match, rules, career upgrades, rival managers, touchline decisions, club ledger, scorebook and the computer player |
| `src/game` | The match as an Effect UI component: model, messages, update and views |
| `src/online` | What the browser and server agree on, and the match room as pure functions |
| `src/server/worker.ts` | The Cloudflare Worker, with one Durable Object per online match |
| `src/App.ts` | The set-up screen, which mounts the match |
| `scripts/simulate.ts` | Plays the computer against itself, for balancing |

Online, the server plays the match with the same rules. The browser sends orders and
shows what comes back, and only gets ahead of the server when no dice are involved.
It never learns the seed: the room draws a new one for every order.

`bun run dev` starts the site and, with `scripts/rooms.ts`, the real Worker in
`workerd`. To play yourself, open the link in a private window, since a browser
remembers its seat in a match.

The dice are part of the match state, so the rules are pure functions and a seed
replays the same match. `src/game/sounds.ts` decides which sounds an order makes and
`src/game/synth.ts` makes them with Web Audio, so there are no sound files. The odds on screen come from the rules themselves: a
forecast plays out every way the dice can fall.

```sh
bun test
bun run build
bun run simulate 100 Professional Grandmaster
```

Piece stats are in `src/domain/Piece.ts`. Run the simulation after changing them.
[docs/balancing.md](docs/balancing.md) explains how to read its numbers and what a
healthy game looks like.

[Effect UI](https://github.com/Effect-TS/ui) is a preview that is not on npm yet,
so `package.json` pins a snapshot build by commit. Move its three packages and
`effect` together.

## Deployment

Every push to `main` is tested and then deployed to Cloudflare by
`.github/workflows/ci.yml`. [Alchemy](https://alchemy.run) describes the site and
its domain in `alchemy.run.ts`. The workflow needs two repository secrets,
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.

Alchemy stays on beta.87 for now, because later versions need a newer `effect`
than the Effect UI snapshot is built for.

Created in [T3 Code](https://t3.codes).
