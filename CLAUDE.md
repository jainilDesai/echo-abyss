# Echo Abyss

Read `docs/STATUS.md` first, then `docs/SPEC.md` (the source of truth) for anything it does not settle.

- Play: double-click `play.command`, or `npm run dev` and open http://localhost:5173 in Chrome.
- Unit and headless simulation tests: `npm test`. Browser tests in real Chrome windows: `npm run test:e2e`
  (functional tests in parallel, then the soak alone). Don't run the two suites together: load skews both.
- Screenshots of chosen spots: `node tests/e2e/look.mjs` with `npm run dev` running. Look at them.
- `npm run bench` compares propagation methods; `node bench/gates.ts` lists openings found from several spots.

Conventions
- `src/acoustics`, `src/world`, `src/sim` and `src/mic/analyzer.ts` are pure: no DOM, no clock, seeded randomness only.
- Every sound is an `AcousticEvent`. Creatures, when they exist, may only learn of the world through one.
- Tuning constants for sound live in `src/acoustics/tuning.ts`.
- Exact dependency versions. No network use at run time. Commit with plain `git commit`; do not override identity.
