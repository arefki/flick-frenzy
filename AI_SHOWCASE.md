# AI-Powered Workflow Story — Flick Frenzy

Flick Frenzy was built with **JetBrains Junie** (AI Coding Agent, Junie CLI)
as the required JetBrains tool for the Cloud9 x JetBrains hackathon.

## How Junie was used

1. **Review pass.** Junie reviewed `game.js` and `index.html` and found
   7 issues: 2 High (keyboard shortcuts firing while typing initials; rounds
   exceeding 60 real seconds after frame stalls), 4 Medium (blocked
   `localStorage` getter, save-outcome reporting, heatmap overflow, large
   update substeps) and 1 Low (click coordinates including the canvas border).
2. **Fix pass.** A Junie task applied all 7 fixes. Every fix was re-verified
   independently and both test suites were re-run green (Node simulation
   29/29, browser self-test 16/16).
3. **Polish pass (10 Dec 2026).** Junie added the S/A/B/C performance grade,
   animated attract-screen demo targets, fullscreen (button + F key),
   touch-friendly hints and a copy-score button with clipboard fallback,
   plus regression tests. Suites re-run green: simulation 29/29,
   regression 21/21.

## What AI accelerated

The deterministic engine design made AI output verifiable: seeded RNG,
fake-storage leaderboard tests and a scripted browser self-test mean every
Junie change is checked by tests, not by eyeballing. Junie was strongest at
edge-case hunting (stalls, storage failures, coordinate borders) — exactly
the failure modes a booth machine hits during sustained use.

Project rules and the build log live in `.junie/` in this repository.
