# Balancing with simulated matches

`scripts/simulate.ts` plays whole matches between two computer sides and prints
how often everything happened: goals, passes, tackles, saves and so on. Run it
after any change that could shift the balance, then compare the numbers with
the reference below. Changes like that include:

- the rules in `src/domain/Rules.ts`
- piece stats, patterns or the line-up in `src/domain/Piece.ts`
- the pitch size in `src/domain/Board.ts`
- orders per turn or the clock in `src/domain/Match.ts`
- the computer's weights in `src/domain/Rival.ts`
- career upgrades in `src/domain/Career.ts`

## Running it

```sh
bun run simulate [matches] [ivory level] [ebony level] [ivory upgrades] [ebony upgrades] [ivory manager] [ebony manager]
bun run simulate 100 Professional Professional
bun run simulate 40 Grandmaster Grandmaster 7 7
bun run simulate 40 Professional Professional 0 0 - IvoKestrel
```

The defaults are 20 matches, Professional against Professional. The levels are
`Amateur`, `Professional` and `Grandmaster`.

The two upgrade counts are how many random career upgrades each side brings, 0
by default. They are drawn the way a career opponent draws them, so 7 is what the
last career opponent has. Each match draws new ones.

The last two arguments put a named rival manager in charge of a side, by id from
`src/domain/Managers.ts`, or `-` for the plain level weights. A manager's `style`
scales the base weights on top of the level given before it, so pass a level
that suits the manager, for example `Professional` with `IvoKestrel`.

Career rounds use `rivalSetup` in `src/domain/Managers.ts`: from round two the
manager's signature upgrade takes the place of one random upgrade, so a round
still brings one upgrade per stage cleared. The simulation below uses the plain
random `opponentSetup`, so signatures are checked by the career tests rather
than by these match averages.

Each match uses seed `1000 + n`, and the sides take turns to kick off. The same
code therefore always gives the same numbers. Two versions of the code are
compared on the same matches, so a difference comes from the change, not the
dice.

The script throws if a piece goes missing or two pieces share a square. It
counts the pieces at kick-off, so extra pawns are fine. The counts in
`test/rules.test.ts` and `test/rival.test.ts` are fixed at 16 for eight a side,
so **update those when the squad size changes**.

### How long it takes

On an M-series Mac, one process:

| Match-up | Time per match |
| --- | --- |
| Professional v Professional | about 1.5 s |
| Amateur v Grandmaster | about 2.5 s |
| Grandmaster v Grandmaster | about 4 s |

Runs are single-threaded, so start several at once in the background and wait
for all of them. Write each one to its own file. With eight at once, each
slows down to about half speed.

```sh
out=/tmp/sim   # or the session's scratchpad
mkdir -p $out
bun run simulate 100 Professional Professional > $out/pp.txt 2>&1 &
bun run simulate 40 Grandmaster Grandmaster > $out/gg.txt 2>&1 &
bun run simulate 40 Amateur Grandmaster > $out/ag.txt 2>&1 &
wait
grep -HE "Scored|Tackle |^Pass|Shoot|draws|wins|kicked off|thinking" $out/*.txt
```

## Reading the output

First comes each match's score, Ivory first. Then come averages per match.
Lines with no indent count the orders the computer chose. Indented lines count
what happened as a result. A line is left out when its count is 0, for
example `wins Ivory` when Ivory won nothing.

| Line | Means |
| --- | --- |
| `Move`, `Pass`, `Shoot`, `Tackle` | Orders given |
| `EndTurn` | Turns ended. Each half has a fixed number of turns |
| `Resume` | Restarts after a goal or half-time |
| `  Scored` | Goals, both sides together |
| `  Passed` / `  PlayedIntoSpace` | Passes that reached a teammate / an empty square |
| `  CollectedBall` | Loose balls picked up |
| `  Intercepted` | Passes cut out |
| `  Saved`, `  Blocked`, `  MissedTarget` | Shots that didn't go in |
| `  Tackled` | Successful tackles. Tackles always succeed, so this equals `Tackle` |
| `  Promoted` | Pawns that reached the far line |
| `  goal in the turn kicked off` | Goals in the very first turn of a match. Should be 0 |
| `  orders unused` | Orders left over when a turn ended |
| `goals Ivory`, `goals Ebony` | Goals per side |
| `wins Ivory`, `wins Ebony`, `draws` | Share of matches |
| `shootout Ivory`, `shootout Ebony` | Draws decided on penalties |
| `thinking` | How long the computer took per order, on average and at worst |

## What healthy looks like

- **Goals:** 1 to 2 a match between equal sides. Fewer than about 0.8 means
  the game has stalled. More than about 2.5 means defending no longer works.
- **Kick-off:** 0 goals in the turn kicked off. Otherwise a side can score
  before the other has moved.
- **Equal sides:** Ivory and Ebony win about equally often. With 100 matches a
  gap of up to about 0.15 in win share is noise; see below.
- **Levels:** Grandmaster beats Amateur in at least 80 % of matches. If not, the
  levels no longer mean anything.
- **Tackles:** about 3 to 6 a match. Close to 0 means the computer has stopped
  pressing, so a carrier can sit on the ball.
- **Unused orders:** below 1 a match. Higher means the computer can't find
  anything worth doing.
- **Thinking:** worst case below about 400 ms for Grandmaster. The game shows
  each order, so slow thinking is felt directly.

### Noise

Goals per match vary a lot from match to match. Over 100 matches the average
goals is good to about ±0.1, and each side's win share to about ±0.05. Treat
smaller differences as noise. Don't tune to them. Use 100 matches or more for a
decision, and 40 for a quick look.

## Reference numbers

At commit `d1d6c05`: eight a side on a 15 × 11 pitch. The numbers in the match-up are
upgrades a side.

| Match-up (matches) | Goals | Passes | Shots | Tackles | Clearances | Draws | Wins Ivory / Ebony | Worst thinking |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Professional v Professional (100) | 0.99 | 9.1 | 1.8 | 3.9 | 0.8 | 0.36 | 0.36 / 0.28 | about 230 ms |
| Grandmaster v Grandmaster (40) | 1.10 | 11.8 | 2.1 | 5.4 | 0.9 | 0.45 | 0.25 / 0.30 | about 360 ms |
| Amateur v Grandmaster (40) | 1.10 | 9.5 | 2.2 | 3.9 | 1.1 | 0.15 | 0.03 / 0.82 | about 230 ms |
| Professional 4 v Professional 4 (100) | 1.54 | 9.9 | 2.9 | 7.0 | 1.3 | 0.31 | 0.24 / 0.45 | about 320 ms |
| Grandmaster 7 v Grandmaster 7 (40) | 2.27 | 13.3 | 4.5 | 9.3 | 2.2 | 0.30 | 0.28 / 0.42 | about 410 ms |

The thinking times were taken with five runs at once, except the last, which
had four. The Ebony lead in the fourth row is noise: 140 matches on other seeds
gave 0.38 / 0.34. Upgrades make for more goals and tackles, so compare an
upgraded run with an upgraded row, not with the healthy ranges above.

Update this table when a change moves the numbers on purpose. The rows above
use the plain level weights, with no manager in charge. Named managers apply
their `style` multipliers on top of those weights, so their purpose is to make a
tier play with a different temperament, not to move the plain-level reference.

## Tuning the computer

The computer scores positions with `weights` and `LOOSE_PRESS` in
`src/domain/Rival.ts`. Named managers change a subset of those weights through
`style` in `src/domain/Managers.ts`: `press` and `dodge` for how hard a side
hunts the ball, `cover`, `shape` and `unmarked` for how much it protects goal
and passing lanes, `risk` for how brave it is on the ball, and `threat`,
`openings`, `upfield` and `possession` for how much it values going forward.
Simulate a manager against the plain level with the last argument shown above.
After a rule or squad change, check its pressing first:
if `Tackle` drops a lot, the computer has gone passive. `LOOSE_PRESS` is the
crowding a side gets without trying, so it grows with the number of pieces
near the ball. `FULL_PRESS` is where more crowding stops counting. Set it too
high and the computer surrounds a carrier without ever tackling it.

To try values without editing the real code, work on a copy:

```sh
tune=/tmp/tune   # or the session's scratchpad
rm -rf $tune && mkdir $tune
cp -R src scripts package.json tsconfig.json $tune/
ln -s "$PWD/node_modules" $tune/node_modules
cd $tune
# Read a weight from the environment.
sed -i '' 's/risk: 0.45,/risk: Number(process.env.RK),/' src/domain/Rival.ts
for r in 0.3 0.45 0.6; do
  RK=$r bun scripts/simulate.ts 100 Professional Professional > risk-$r.txt 2>&1 &
done
wait
```

`sed -i ''` is the macOS form; on Linux use `sed -i`. Check the `sed` matched
with `grep -c process.env src/domain/Rival.ts` before running. Otherwise every
run measures the unchanged code.

In zsh, a variable holding `A=1 B=2` does not split into two assignments. Write
`env ${=vars} bun ...` in zsh, or set each variable directly.

Self-play with both sides on the same setting shows how the game looks, not
whether the setting plays better. To find out which plays better, let the sides
use different values, for example by reading the value per side:

```ts
const press = Number((me === "Ivory" ? process.env.LPI : process.env.LPE) ?? 1.5)
```

Run each pair both ways round (`LPI=2 LPE=3` and `LPI=3 LPE=2`), so kick-off
order cancels out. Pick the value that wins more, or the one that gives the
healthier game when neither wins clearly. Then set it in the real
`src/domain/Rival.ts`, run `bun test`, and run the standard three runs again.

## Reporting

Put the before and after numbers for goals, tackles and win shares in the
commit message or the pull request description, along with the matches each
run played.
