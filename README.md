# FLICK FRENZY

60-second booth aim gauntlet for the **Cloud9 x JetBrains "Sky's The Limit"
Hackathon 2026, Category 3 (Event Mini Game)**. $25,000 prize pool; deadline
13 Jan 2027 02:00 WIB; internal submit target Sat 10 Jan 2027.

Original work — no Riot assets, names, or IP anywhere.

## Play

- Tap or click Start, or press **Enter**, to start. Tap or click targets before
  they shrink away. Targets pop, shrink and drift; animated attract-screen
  targets are cosmetic.
- Combos multiply your score (up to x3.00). A missed click breaks the combo.
- **Clutch round** (last 20 seconds): faster spawns, smaller targets, +50%
  score, special clutch targets.
- Golden targets are rare and worth 500 points.
- One session is exactly 60 seconds. **R** restarts, **M** toggles sound, and
  **F** or the fullscreen button toggles fullscreen where supported.
- Grades require both the score and raw (not rounded) accuracy thresholds:
  **S**: at least 20,000 points and 90% accuracy; **A**: at least 12,000 and
  80%; **B**: at least 6,000 and 65%; **C** otherwise.
- The score screen has a copy-score button. If clipboard access fails, the
  score can be selected and copied manually.
- Local leaderboard (top 8) is stored in `localStorage` — no network, works
  offline on a booth machine with no Wi-Fi.

## Run

Zero build step, zero dependencies, zero network calls.

```sh
# Option 1: just open the file
open index.html            # or double-click it

# Option 2: serve locally (any static server)
python3 -m http.server 8321
# then visit http://localhost:8321/
```

## Self-test (headless verification)

```sh
python3 -m http.server 8321 &
google-chrome --headless=new --no-sandbox --disable-gpu \
  --dump-dom 'http://localhost:8321/index.html?selftest=1' | grep -A40 'id="selftest"'
```

`?selftest=1` drives the real engine with a seeded RNG through a full
60-second round (aimbot hits + deliberate misses) and prints PASS/FAIL lines
for: round end, 60 s duration, hits/misses, accuracy range, phase-3 reach,
combo/best-flick tracking, heatmap logging, board save + persistence across
instances, instant reset, session < 3 min, and render without throwing.

## Files

| File | What it is |
|---|---|
| `index.html` | Page shell, input wiring, WebAudio bleeps, `?selftest=1` harness |
| `game.js` | Deterministic engine (states, spawner, scoring, combos, phases, leaderboard, heatmap, canvas rendering). Also loadable in Node for tests. |
| `style.css` | Booth styling, system fonts only |
| `tests/sim-test.js` | Node simulation test (seeded RNG, fake storage) — `node tests/sim-test.js` |
| `tests/regression-test.js` | Node regression test — `node tests/regression-test.js` |
| `.junie/` | Junie CLI project config + build log (JetBrains-tool evidence) |

## Status

- 4 Dec 2026: scaffold — playable end-to-end (attract → 60 s round →
  score screen with stats, heatmap, leaderboard, instant reset). Verified by
  Node sim test + headless-Chromium self-test (see `.junie/JUNIE_LOG.md`).
- Next: Junie-authenticated build passes (polish, juice, balance tuning),
  demo video, submission write-ups.
