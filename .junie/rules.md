# Junie project rules — FLICK FRENZY (Cloud9 x JetBrains Hackathon 2026, Cat 3)

## Project
- Vanilla JS + HTML5 canvas, ZERO build step, ZERO dependencies, ZERO network
  calls at runtime. Static files only: `index.html`, `game.js`, `style.css`.
- Original work only: no Riot assets, names, or IP. No external fonts, images,
  or CDNs. System fonts only. localStorage only (leaderboard).
- One session is exactly 60 seconds; mouse-only controls; R = instant reset;
  M = sound toggle. Works fully offline after load.

## Coding conventions
- `game.js` is the deterministic engine: time advances only via `update(dtMs)`,
  randomness via injectable RNG, persistence via injectable storage. It must
  keep working in Node (`module.exports`) for `tests/sim-test.js`.
- Keep the engine render-free of DOM access (rendering takes a ctx).
- Every change must keep `node tests/sim-test.js` green AND the in-page
  `?selftest=1` harness green (headless Chromium).
- UI copy is English (Devpost requires English materials).

## Verification (run before claiming anything done)
1. `node tests/sim-test.js`
2. Serve + headless Chromium `?selftest=1`, grep the `#selftest` block for FAIL.
3. `grep -RInE 'https?://|//cdn|fetch\(|XMLHttpRequest|import ' --include='*.js' --include='*.html' .`
   (excluding this rules file's own prose) — must return nothing: no network.
