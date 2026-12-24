# Notes for agents

Chess Ball is a turn-based football game on a chessboard, built with Effect and
Effect UI. The README covers the rules and how the code is laid out.

- Use Bun: `bun install`, `bun test`, `bun run build`, `bun run dev`.
- `bun run build` also type-checks. Run it with `bun test` before committing.
- A push to `main` deploys to chessball.rutdal.se through
  `.github/workflows/ci.yml`. Only push when asked to.
- After a change to the rules, pieces, line-up, pitch or computer player, run
  the simulated matches in [docs/balancing.md](docs/balancing.md). Report how
  goals, tackles and win shares moved.
- After a change to the rules, or to a message in `src/online/Protocol.ts`, raise
  the number in `PROTOCOL` there. Pages that are still open are then asked to
  reload.
- `test/worker.test.ts` waits out a real 30-second turn. Run it beside the other
  tests, not after them.
