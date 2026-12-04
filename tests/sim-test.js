/* Node simulation test for the Flick Frenzy engine.
 * Runs the real game logic with a seeded RNG + fake storage through a full
 * 60-second round. No DOM, no canvas, no network.
 * Usage: node tests/sim-test.js   (exit 0 = all pass)
 */
'use strict';
const assert = require('node:assert');
const FlickFrenzy = require('../game.js');

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { console.error('FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
}

function fakeStorage() {
  const store = {};
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    _store: store
  };
}

const storage = fakeStorage();
const g = new FlickFrenzy({ rng: FlickFrenzy.createRng(20261204), storage });

check('starts on attract screen', () => assert.strictEqual(g.screen, 'attract'));
check('board empty on fresh storage', () => assert.deepStrictEqual(g.loadBoard(), []));

g.start();
check('start() enters playing', () => assert.strictEqual(g.screen, 'playing'));
check('timer starts at 60s', () => assert.strictEqual(g.timeLeftMs, 60000));

let steps = 0, deliberateMisses = 0, sawPhase2 = false, sawPhase3 = false, sawGold = false;
while (g.screen === 'playing' && steps < 6000) {
  g.update(16);
  steps++;
  if (g.phase === 2) sawPhase2 = true;
  if (g.phase === 3) sawPhase3 = true;
  if (g.targets.some((t) => t.type === 'gold')) sawGold = true;
  if (g.targets.length > 0) {
    const t = g.targets[g.targets.length - 1];
    assert.strictEqual(g.click(t.x, t.y), 'hit');
  } else if (steps % 37 === 0) {
    assert.strictEqual(g.click(480, 300), 'miss'); // empty space
    deliberateMisses++;
  }
}

check('round ends on score screen', () => assert.strictEqual(g.screen, 'score'));
check('round lasted 60s', () => assert.ok(g.timeMs >= 60000 && g.timeMs < 61000, 'timeMs=' + g.timeMs));
check('took a sane number of steps', () => assert.ok(steps > 3000 && steps < 5000, 'steps=' + steps));
check('hits recorded', () => assert.ok(g.hits > 20, 'hits=' + g.hits));
check('deliberate misses recorded', () => assert.ok(deliberateMisses > 0 && g.misses === deliberateMisses, 'misses=' + g.misses));
check('accuracy in (0,1]', () => assert.ok(g.accuracy() > 0 && g.accuracy() <= 1, 'acc=' + g.accuracy()));
check('reached phase 2', () => assert.ok(sawPhase2));
check('reached phase 3 (clutch)', () => assert.ok(sawPhase3));
check('gold target appeared', () => assert.ok(sawGold));
check('score positive', () => assert.ok(g.score > 0, 'score=' + g.score));
check('combo tracked', () => assert.ok(g.maxCombo > 0, 'maxCombo=' + g.maxCombo));
check('best flick tracked', () => assert.ok(g.bestFlick >= 0, 'bestFlick=' + g.bestFlick));
check('fastest reaction tracked', () => assert.ok(g.fastestReactionMs !== null && g.fastestReactionMs >= 0, 'rxn=' + g.fastestReactionMs));
check('heatmap log matches hits', () => assert.strictEqual(g.hitLog.length, g.hits));
check('phase stats add up', () => {
  const h = g.phaseStats.reduce((a, p) => a + p.hits, 0);
  const s = g.phaseStats.reduce((a, p) => a + p.shots, 0);
  assert.strictEqual(h, g.hits);
  assert.strictEqual(s, g.shots);
});
check('clicks ignored after round end', () => assert.strictEqual(g.click(100, 100), null));

const res = g.saveScore('tst');
check('saveScore normalizes initials', () => assert.strictEqual(res.board[0].name, 'TST'));
check('saveScore ranks #1', () => assert.strictEqual(res.rank, 0));

const g2 = new FlickFrenzy({ rng: FlickFrenzy.createRng(7), storage });
check('board persists across instances', () => {
  const b = g2.loadBoard();
  assert.strictEqual(b.length, 1);
  assert.strictEqual(b[0].score, g.score);
});
check('lower score ranks below', () => {
  g2.start();
  g2.update(1000);
  const r2 = g2.saveScore('LOW');
  assert.strictEqual(r2.rank, 1);
  assert.strictEqual(g2.loadBoard().length, 2);
});
check('board caps at 8', () => {
  for (let i = 0; i < 10; i++) { g2.score = i * 10; g2.saveScore('P' + i); }
  assert.strictEqual(g2.loadBoard().length, 8);
  assert.strictEqual(g2.loadBoard()[0].score, g.score); // top score still first
});

g2.toAttract();
check('instant reset returns to attract with zeroed round', () => {
  assert.strictEqual(g2.screen, 'attract');
  assert.strictEqual(g2.score, 0);
  assert.strictEqual(g2.hits, 0);
});

const g3 = new FlickFrenzy({ rng: FlickFrenzy.createRng(99), storage: fakeStorage() });
g3.start();
g3.update(100);
check('spawn produces targets within bounds', () => {
  // force several spawns
  for (let i = 0; i < 40; i++) g3.update(700);
  assert.ok(g3.targets.length > 0, 'targets=' + g3.targets.length);
  for (const t of g3.targets) {
    assert.ok(t.x >= 70 && t.x <= 890, 'x=' + t.x);
    assert.ok(t.y >= 100 && t.y <= 470, 'y=' + t.y);
    assert.ok(t.r > 0 && t.r <= t.r0, 'r=' + t.r);
  }
});
check('targets shrink over time', () => {
  const g4 = new FlickFrenzy({ rng: FlickFrenzy.createRng(4242), storage: fakeStorage() });
  g4.start();
  let guard = 0;
  while (g4.targets.length === 0 && guard++ < 20) g4.update(100);
  assert.ok(g4.targets.length > 0, 'no target spawned');
  const t = g4.targets[0];
  const rBefore = t.r;
  const ageBefore = g4.timeMs - t.bornAt;
  assert.ok(ageBefore < 950, 'target too old to test shrink, age=' + ageBefore);
  g4.update(200);
  assert.ok(g4.targets.includes(t), 'target expired mid-check');
  assert.ok(t.r < rBefore, 'r=' + t.r + ' was ' + rBefore);
});
check('targets expire unhit', () => {
  const before = g3.targets.slice();
  g3.update(3000);
  assert.ok(before.every((t) => !g3.targets.includes(t)), 'old targets did not expire');
});

console.log('\n' + passed + ' checks passed.' + (process.exitCode ? ' (FAILURES PRESENT)' : ''));
