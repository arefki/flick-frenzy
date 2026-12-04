'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const FlickFrenzy = require('../game.js');

let failures = 0;
function check(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failures++; console.error('FAIL ' + name + ' — ' + e.message); }
}
function storage() {
  let value = null;
  return { getItem: () => value, setItem: (key, v) => { value = v; } };
}
function browser(selftest) {
  let now = 0, nextFrame, game;
  const handlers = {};
  const ctx = new Proxy({}, { get: (obj, key) => obj[key] || (key === 'createLinearGradient'
    ? () => ({ addColorStop() {} }) : () => {}), set: (obj, key, value) => (obj[key] = value, true) });
  const elements = {};
  for (const id of ['game', 'score-panel', 'initials', 'save-score', 'save-status', 'play-again', 'to-menu', 'sound-toggle', 'selftest']) {
    const classes = new Set(id === 'score-panel' || id === 'selftest' ? ['hidden'] : []);
    elements[id] = {
      value: '', textContent: '', disabled: false,
      classList: { contains: (c) => classes.has(c), toggle: (c, on) => on ? classes.add(c) : classes.delete(c), remove: (c) => classes.delete(c) },
      addEventListener: (type, fn) => { handlers[id + ':' + type] = fn; },
      focus() {}
    };
  }
  const canvas = elements.game;
  Object.assign(canvas, { width: 960, height: 540, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 480, height: 270 }) });
  const document = { getElementById: (id) => elements[id], addEventListener: (type, fn) => { handlers['document:' + type] = fn; } };
  function Game(opts) {
    const instance = new FlickFrenzy(opts || { rng: FlickFrenzy.createRng(1), storage: storage() });
    if (!game) game = instance;
    return instance;
  }
  Game.createRng = FlickFrenzy.createRng;
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script, { document, FlickFrenzy: Game, window: {}, location: { search: selftest ? '?selftest=1' : '' }, URLSearchParams,
    Date: class extends Date { static now() { return now; } },
    performance: { now: () => now }, requestAnimationFrame: (fn) => { nextFrame = fn; }, setTimeout() {},
    getComputedStyle: () => ({ borderLeftWidth: '2px', borderRightWidth: '2px', borderTopWidth: '2px', borderBottomWidth: '2px', paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px' }) });
  return { elements, handlers, game: () => game, setNow: (v) => { now = v; }, frame: (v) => { now = v; nextFrame(v); } };
}

check('editable fields do not trigger shortcuts', () => {
  const b = browser(), g = b.game();
  g.start(); g.score = 123; g._endRound();
  for (const tagName of ['INPUT', 'TEXTAREA']) for (const key of ['r', 'R', 'm', 'M']) {
    b.handlers['document:keydown']({ key, target: { tagName } });
  }
  assert.strictEqual(g.screen, 'score'); assert.strictEqual(g.score, 123);
  assert.notStrictEqual(b.elements['sound-toggle'].textContent, 'SOUND: OFF');
  b.handlers['document:keydown']({ key: 'm', target: { tagName: 'BODY' } });
  assert.strictEqual(b.elements['sound-toggle'].textContent, 'SOUND: OFF');
  b.handlers['document:keydown']({ key: 'r', target: { tagName: 'BODY' } });
  assert.strictEqual(g.screen, 'playing');
});

check('wall clock starts at input and survives frame stalls', () => {
  const b = browser();
  b.setNow(30000); b.handlers['document:keydown']({ key: 'Enter', target: { tagName: 'BODY' } });
  b.frame(30050); assert.strictEqual(b.game().timeMs, 50);
  b.frame(89999); assert.strictEqual(b.game().screen, 'playing');
  b.frame(90000); assert.strictEqual(b.game().screen, 'score');
});

check('click after deadline cannot score before next frame', () => {
  const b = browser();
  b.handlers['document:keydown']({ key: 'Enter', target: { tagName: 'BODY' } });
  b.setNow(60001); b.handlers['game:pointerdown']({ clientX: 100, clientY: 100 });
  assert.strictEqual(b.game().screen, 'score'); assert.strictEqual(b.game().shots, 0);
});

check('blocked localStorage getter does not prevent construction', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  try { assert.strictEqual(new FlickFrenzy().storage, null); }
  finally { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage; }
});

check('save outcome distinguishes success, full board, and storage failure', () => {
  const store = storage(), g = new FlickFrenzy({ storage: store });
  for (let i = 1; i <= 8; i++) { g.score = i; assert.strictEqual(g.saveScore('A').saved, true); }
  g.score = 0;
  let result = g.saveScore('LOW');
  assert.strictEqual(result.saved, false); assert.strictEqual(result.rank, -1);
  assert.strictEqual(g.loadBoard().length, 8);
  const broken = new FlickFrenzy({ storage: { getItem: () => null, setItem: () => { throw new Error('blocked'); } } });
  result = broken.saveScore('ERR'); assert.strictEqual(result.saved, false);
  assert.strictEqual(broken.lastScoreEntry, null);
  const absent = new FlickFrenzy({ storage: null });
  assert.strictEqual(absent.saveScore('ERR').saved, false);
});

check('save UI reports actual outcomes', () => {
  const b = browser(), g = b.game();
  g.storage = { getItem: () => null, setItem: () => { throw new Error('blocked'); } };
  b.handlers['save-score:click']();
  assert.match(b.elements['save-status'].textContent, /could not|unable|failed/i);
  assert.strictEqual(b.elements['save-score'].disabled, false);
  g.storage = storage();
  for (let i = 1; i <= 8; i++) { g.score = i; g.saveScore('A'); }
  g.score = 0; b.handlers['save-score:click']();
  assert.match(b.elements['save-status'].textContent, /top 8|top eight/i);
  g.score = 100; b.handlers['save-score:click']();
  assert.match(b.elements['save-status'].textContent, /Saved! Rank #1/);
});

check('heatmap shows every row within the score screen', () => {
  const g = new FlickFrenzy({ storage: storage() }), arcs = [];
  for (let row = 0; row < 7; row++) for (let hit = 0; hit < 5; hit++) g.hitLog.push({ x: 100, y: 100 + (row + 0.5) * 370 / 7 });
  const ctx = new Proxy({}, { get: (obj, key) => key === 'arc' ? (...args) => arcs.push(args) : () => {}, set: () => true });
  g._renderScore(ctx);
  assert.strictEqual(arcs.length, 7);
  for (const [x, y, radius] of arcs) assert.ok(y - radius >= 330 && y + radius <= 500, 'y=' + y);
  assert.ok(arcs.every((arc, i) => i === 0 || arc[1] > arcs[i - 1][1]));
});

check('large updates process spawn times and target movement chronologically', () => {
  function makeGame() {
    const g = new FlickFrenzy({ rng: FlickFrenzy.createRng(1), storage: storage() });
    const births = [];
    g._spawnTarget = function () {
      births.push(this.timeMs);
      this.targets.push({ x: 200, y: 200, vx: 100, vy: 0, r: 20, r0: 20, bornAt: this.timeMs, lifeMs: 10000 });
    };
    g.start(); return { g, births };
  }
  const large = makeGame(), small = makeGame();
  large.g.update(1750);
  for (let i = 0; i < 175; i++) small.g.update(10);
  assert.deepStrictEqual(large.births, [450, 1100, 1750]);
  assert.deepStrictEqual(large.births, small.births);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(large.g.targets[i].x - small.g.targets[i].x) < 1e-8);
  assert.strictEqual(large.g.targets[2].x, 200);
});

check('large updates handle phase and expiry boundaries', () => {
  const g = new FlickFrenzy({ rng: FlickFrenzy.createRng(5), storage: storage() });
  const phases = [];
  const spawn = g._spawnTarget;
  g._spawnTarget = function () { phases.push([this.timeMs, this.phase]); spawn.call(this); };
  g.start(); g.update(41000);
  assert.ok(phases.length > 50);
  assert.deepStrictEqual(g.events.filter((e) => e.kind === 'phase').map((e) => e.phase), [2, 3]);
  assert.ok(phases.every(([time, phase]) => phase === g.phaseFor(time)));
  assert.ok(g.targets.every((t) => g.timeMs - t.bornAt < t.lifeMs));
});

check('full target slots reopen at expiry and phase changes apply immediately', () => {
  const g = new FlickFrenzy({ rng: FlickFrenzy.createRng(1), storage: storage() });
  const births = [];
  g._spawnTarget = function () {
    births.push([this.timeMs, this.phase]);
    this.targets.push({ x: 200, y: 200, vx: 0, vy: 0, r: 20, r0: 20, bornAt: this.timeMs, lifeMs: 10000 });
  };
  g.start(); g.spawnTimerMs = 650;
  for (let i = 0; i < 4; i++) g.targets.push({ x: 200, y: 200, vx: 0, vy: 0, r: 20, r0: 20, bornAt: 0, lifeMs: 1000 });
  g.update(1000);
  assert.deepStrictEqual(births, [[1000, 1]]);
  g.targets = []; g.timeMs = 19900; g.timeLeftMs = 40100; g.spawnTimerMs = 470;
  g.update(100);
  assert.deepStrictEqual(births[1], [20000, 2]);
});

check('seeded long updates preserve spawn history across update sizes', () => {
  function run(seed, step) {
    const g = new FlickFrenzy({ rng: FlickFrenzy.createRng(seed), storage: storage() });
    const births = [], spawn = g._spawnTarget;
    g._spawnTarget = function () { spawn.call(this); births.push([this.timeMs, this.phase, this.targets[this.targets.length - 1].type]); };
    g.start();
    for (let time = 0; time < 59000; time += step) g.update(Math.min(step, 59000 - time));
    return births;
  }
  for (const seed of [1, 5, 20261204]) {
    const large = run(seed, 59000), small = run(seed, 10);
    assert.strictEqual(large.length, small.length);
    for (let i = 0; i < large.length; i++) {
      assert.ok(Math.abs(large[i][0] - small[i][0]) < 1e-6);
      assert.deepStrictEqual(large[i].slice(1), small[i].slice(1));
    }
  }
});

check('pointer coordinates use the canvas content box', () => {
  const b = browser(), g = b.game();
  g.start(); let point;
  g.click = (x, y) => { point = [x, y]; };
  b.handlers['game:pointerdown']({ clientX: 12, clientY: 22 });
  assert.deepStrictEqual(point, [0, 0]);
  b.handlers['game:pointerdown']({ clientX: 488, clientY: 288 });
  assert.ok(Math.abs(point[0] - 960) < 1e-8 && Math.abs(point[1] - 540) < 1e-8);
});

check('browser self-test completes', () => {
  const b = browser(true);
  assert.match(b.elements.selftest.textContent, /SELFTEST: ALL PASS/);
});

if (failures) process.exitCode = 1;