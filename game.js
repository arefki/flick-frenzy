/* FLICK FRENZY — Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026, Category 3.
 * 60-second booth aim gauntlet. Vanilla JS, zero build step, zero network.
 * Original work: no Riot assets, names, or IP anywhere.
 *
 * Engine is deterministic and testable: time advances only via update(dtMs),
 * randomness via an injectable RNG, persistence via an injectable storage.
 * Works in the browser (window.FlickFrenzy) and in Node (module.exports).
 */
(function (global) {
  'use strict';

  var W = 960, H = 540;
  var ROUND_MS = 60000;
  var SPAWN = { minX: 70, maxX: 890, minY: 100, maxY: 470 };
  var BOARD_KEY = 'flickFrenzy.board.v1';
  var MAX_BOARD = 8;

  // Per-phase tuning: [phase1 0-20s, phase2 20-40s, phase3 40-60s "CLUTCH"]
  var PHASES = [
    { until: 20000, interval: 650, maxTargets: 4, swiftChance: 0.12, goldChance: 0.05, clutch: false },
    { until: 40000, interval: 480, maxTargets: 5, swiftChance: 0.22, goldChance: 0.06, clutch: false },
    { until: 60000, interval: 340, maxTargets: 6, swiftChance: 0.30, goldChance: 0.08, clutch: true }
  ];
  var TARGETS = {
    normal: { rMin: 26, rMax: 40, lifeMin: 1500, lifeMax: 2300, speedMin: 20, speedMax: 60, value: 100, hue: 187 },
    swift:  { rMin: 18, rMax: 26, lifeMin: 950,  lifeMax: 1500, speedMin: 60, speedMax: 120, value: 150, hue: 315 },
    gold:   { rMin: 20, rMax: 20, lifeMin: 1000, lifeMax: 1000, speedMin: 40, speedMax: 80,  value: 500, hue: 45 },
    clutch: { rMin: 14, rMax: 20, lifeMin: 750,  lifeMax: 1100, speedMin: 90, speedMax: 160, value: 250, hue: 12 }
  };

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function dist(x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function FlickFrenzy(opts) {
    opts = opts || {};
    this.width = W;
    this.height = H;
    this.roundMs = ROUND_MS;
    this.rng = opts.rng || Math.random;
    this.storage = null;
    try { this.storage = opts.storage !== undefined ? opts.storage : (typeof localStorage !== 'undefined' ? localStorage : null); } catch (e) {}
    this.dateFn = opts.dateFn || function () { return new Date().toISOString().slice(0, 10); };
    this.reset();
  }

  FlickFrenzy.prototype.reset = function () {
    this.screen = 'attract';       // attract | playing | score
    this.timeMs = 0;               // ms elapsed in current round
    this.timeLeftMs = ROUND_MS;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.shots = 0;
    this.misses = 0;
    this.bestFlick = 0;            // px, longest successful flick
    this.fastestReactionMs = null; // ms, quickest spawn->hit
    this.targets = [];
    this.particles = [];
    this.floaters = [];
    this.events = [];              // drained by the browser layer for sfx/banners
    this.hitLog = [];              // {x,y,phase} for the heatmap
    this.phaseStats = [{ hits: 0, shots: 0 }, { hits: 0, shots: 0 }, { hits: 0, shots: 0 }];
    this.phase = 1;
    this.phaseAnnounced = 0;
    this.spawnTimerMs = 0;
    this.lastClick = null;         // {x,y}
    this.lastScoreEntry = null;    // board entry just saved, if any
    this.ambient = [];
    this.ambientTimeMs = 0;
    var i;
    for (i = 0; i < 5; i++) this.ambient.push(this._makeAmbient());
  };

  FlickFrenzy.prototype._makeAmbient = function () {
    var spec = TARGETS.normal;
    return {
      x: SPAWN.minX + this.rng() * (SPAWN.maxX - SPAWN.minX),
      y: SPAWN.minY + this.rng() * (SPAWN.maxY - SPAWN.minY),
      vx: (this.rng() * 2 - 1) * 30, vy: (this.rng() * 2 - 1) * 30,
      r0: spec.rMin + this.rng() * (spec.rMax - spec.rMin),
      hue: 187, alpha: 0.25
    };
  };

  FlickFrenzy.prototype.phaseFor = function (elapsedMs) {
    if (elapsedMs < PHASES[0].until) return 1;
    if (elapsedMs < PHASES[1].until) return 2;
    return 3;
  };

  FlickFrenzy.prototype.start = function () {
    this.reset();
    this.screen = 'playing';
    this.phase = 1;
    this.phaseAnnounced = 1;
    this.events.push({ kind: 'start' });
    this.spawnTimerMs = 200; // first target pops almost immediately
  };

  FlickFrenzy.prototype.toAttract = function () {
    this.reset();
  };

  FlickFrenzy.prototype.comboMult = function () {
    return 1 + 0.25 * Math.min(this.combo, 8); // x1.00 .. x3.00
  };

  FlickFrenzy.prototype._pickType = function (phaseCfg) {
    var roll = this.rng();
    if (roll < phaseCfg.goldChance) return 'gold';
    if (phaseCfg.clutch && this.rng() < 0.35) return 'clutch';
    if (this.rng() < phaseCfg.swiftChance) return 'swift';
    return 'normal';
  };

  FlickFrenzy.prototype._spawnTarget = function () {
    var cfg = PHASES[this.phase - 1];
    var type = this._pickType(cfg);
    var spec = TARGETS[type];
    var ang = this.rng() * Math.PI * 2;
    var spd = spec.speedMin + this.rng() * (spec.speedMax - spec.speedMin);
    var t = {
      id: this.timeMs + '-' + Math.floor(this.rng() * 1e9),
      type: type,
      x: SPAWN.minX + this.rng() * (SPAWN.maxX - SPAWN.minX),
      y: SPAWN.minY + this.rng() * (SPAWN.maxY - SPAWN.minY),
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r0: spec.rMin + this.rng() * (spec.rMax - spec.rMin),
      r: 0,
      bornAt: this.timeMs,
      lifeMs: spec.lifeMin + this.rng() * (spec.lifeMax - spec.lifeMin),
      hue: spec.hue,
      value: spec.value
    };
    t.r = t.r0;
    this.targets.push(t);
  };

  FlickFrenzy.prototype.update = function (dtMs) {
    var i, t, age;
    dtMs = Math.max(0, dtMs);

    // Ambient drift on the attract screen.
    if (this.screen === 'attract') {
      this.ambientTimeMs += dtMs;
      for (i = 0; i < this.ambient.length; i++) {
        var a = this.ambient[i];
        a.x += a.vx * dtMs / 1000; a.y += a.vy * dtMs / 1000;
        if (a.x < 40 || a.x > W - 40) a.vx *= -1;
        if (a.y < 60 || a.y > H - 40) a.vy *= -1;
      }
      this._updateFx(dtMs);
      return;
    }

    if (this.screen !== 'playing') { this._updateFx(dtMs); return; }

    var endTime = Math.min(ROUND_MS, this.timeMs + dtMs);
    var elapsed = endTime - this.timeMs;
    while (this.timeMs < endTime) {
      var cfg = PHASES[this.phase - 1];
      var next = Math.min(endTime, this.timeMs + 100, cfg.until);
      if (this.targets.length < cfg.maxTargets) {
        next = Math.min(next, this.timeMs + Math.max(0, cfg.interval - this.spawnTimerMs));
      }
      for (i = 0; i < this.targets.length; i++) {
        next = Math.min(next, this.targets[i].bornAt + this.targets[i].lifeMs);
      }
      var step = next - this.timeMs;
      this.timeMs = next;
      this.timeLeftMs = Math.max(0, ROUND_MS - this.timeMs);
      this.spawnTimerMs = Math.min(cfg.interval, this.spawnTimerMs + step);

      for (i = this.targets.length - 1; i >= 0; i--) {
        t = this.targets[i];
        age = this.timeMs - t.bornAt;
        if (this.timeMs >= t.bornAt + t.lifeMs) { this.targets.splice(i, 1); continue; }
        t.x += t.vx * step / 1000;
        t.y += t.vy * step / 1000;
        if (t.x < SPAWN.minX || t.x > SPAWN.maxX) { t.vx *= -1; t.x = clamp(t.x, SPAWN.minX, SPAWN.maxX); }
        if (t.y < SPAWN.minY || t.y > SPAWN.maxY) { t.vy *= -1; t.y = clamp(t.y, SPAWN.minY, SPAWN.maxY); }
        t.r = t.r0 * (1 - 0.5 * (age / t.lifeMs));
      }

      var ph = this.phaseFor(this.timeMs);
      if (ph !== this.phase) {
        this.phase = ph;
        this.events.push({ kind: 'phase', phase: ph });
      }
      cfg = PHASES[this.phase - 1];
      if (this.timeMs < ROUND_MS && this.spawnTimerMs >= cfg.interval - 1e-7 && this.targets.length < cfg.maxTargets) {
        this.spawnTimerMs = 0;
        this._spawnTarget();
      }
    }

    this._updateFx(elapsed);
    if (this.timeLeftMs <= 0) this._endRound();
  };

  FlickFrenzy.prototype._updateFx = function (dtMs) {
    var i;
    for (i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.life -= dtMs;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dtMs / 1000; p.y += p.vy * dtMs / 1000;
      p.vx *= 0.98; p.vy *= 0.98;
    }
    for (i = this.floaters.length - 1; i >= 0; i--) {
      var f = this.floaters[i];
      f.life -= dtMs;
      if (f.life <= 0) { this.floaters.splice(i, 1); continue; }
      f.y -= 40 * dtMs / 1000;
    }
  };

  FlickFrenzy.prototype._burst = function (x, y, hue, n) {
    var i;
    for (i = 0; i < n; i++) {
      var ang = this.rng() * Math.PI * 2;
      var spd = 60 + this.rng() * 180;
      this.particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        life: 350 + this.rng() * 300, hue: hue
      });
    }
  };

  // Returns 'hit' | 'miss' | null (click ignored outside play).
  FlickFrenzy.prototype.click = function (x, y) {
    if (this.screen !== 'playing') return null;
    this.shots++;
    this.phaseStats[this.phase - 1].shots++;

    // Topmost first: last spawned is drawn last.
    var i, t;
    for (i = this.targets.length - 1; i >= 0; i--) {
      t = this.targets[i];
      if (dist(x, y, t.x, t.y) <= t.r) {
        // HIT
        this.targets.splice(i, 1);
        this.hits++;
        this.phaseStats[this.phase - 1].hits++;
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        var mult = this.comboMult();
        var phaseBonus = this.phase === 3 ? 1.5 : 1;
        var gained = Math.round(t.value * mult * phaseBonus / 5) * 5;
        this.score += gained;
        var reaction = this.timeMs - t.bornAt;
        if (this.fastestReactionMs === null || reaction < this.fastestReactionMs) {
          this.fastestReactionMs = reaction;
        }
        if (this.lastClick) {
          var flick = dist(this.lastClick.x, this.lastClick.y, t.x, t.y);
          if (flick > this.bestFlick) this.bestFlick = Math.round(flick);
        }
        this.lastClick = { x: x, y: y };
        this.hitLog.push({ x: t.x, y: t.y, phase: this.phase });
        this._burst(t.x, t.y, t.hue, t.type === 'gold' ? 26 : 14);
        this.floaters.push({ x: t.x, y: t.y - t.r - 6, text: '+' + gained, life: 700, hue: t.hue });
        this.events.push({ kind: 'hit', type: t.type, gained: gained, combo: this.combo });
        return 'hit';
      }
    }

    // MISS — combo breaks.
    this.misses++;
    this.combo = 0;
    this.lastClick = { x: x, y: y };
    this.events.push({ kind: 'miss' });
    return 'miss';
  };

  FlickFrenzy.prototype.accuracy = function () {
    if (this.shots === 0) return 0;
    return this.hits / this.shots;
  };

  FlickFrenzy.prototype.grade = function () {
    var accuracy = this.accuracy();
    if (this.score >= 20000 && accuracy >= 0.9) return 'S';
    if (this.score >= 12000 && accuracy >= 0.8) return 'A';
    if (this.score >= 6000 && accuracy >= 0.65) return 'B';
    return 'C';
  };

  FlickFrenzy.prototype._endRound = function () {
    this.screen = 'score';
    this.targets = [];
    this.events.push({ kind: 'end', score: this.score });
  };

  FlickFrenzy.prototype.loadBoard = function () {
    if (!this.storage) return [];
    try {
      var raw = this.storage.getItem(BOARD_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (e) {
        return e && typeof e.name === 'string' && typeof e.score === 'number';
      });
    } catch (e) { return []; }
  };

  FlickFrenzy.prototype.saveScore = function (initials) {
    var name = String(initials || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    if (!name) name = 'YOU';
    var entry = {
      name: name,
      score: this.score,
      acc: Math.round(this.accuracy() * 100),
      date: this.dateFn()
    };
    var previousBoard = this.loadBoard();
    var board = previousBoard.slice();
    board.push(entry);
    board.sort(function (a, b) { return b.score - a.score; });
    board = board.slice(0, MAX_BOARD);
    var rank = board.indexOf(entry);
    if (rank < 0) return { board: previousBoard, rank: -1, saved: false, reason: 'not-ranked' };
    if (!this.storage) return { board: previousBoard, rank: -1, saved: false, reason: 'storage-error' };
    try { this.storage.setItem(BOARD_KEY, JSON.stringify(board)); }
    catch (e) { return { board: previousBoard, rank: -1, saved: false, reason: 'storage-error' }; }
    this.lastScoreEntry = entry;
    return { board: board, rank: rank, saved: true };
  };

  FlickFrenzy.prototype.statsSummary = function () {
    return {
      score: this.score,
      grade: this.grade(),
      hits: this.hits,
      shots: this.shots,
      misses: this.misses,
      accuracy: Math.round(this.accuracy() * 1000) / 10, // one decimal
      maxCombo: this.maxCombo,
      bestFlick: this.bestFlick,
      fastestReactionMs: this.fastestReactionMs,
      phaseStats: this.phaseStats.map(function (p) {
        return { hits: p.hits, shots: p.shots };
      }),
      durationMs: ROUND_MS
    };
  };

  /* ---------------- Rendering (browser only; skipped in Node tests) -------- */

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  FlickFrenzy.prototype.render = function (ctx) {
    var i, t;
    // Background
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1026');
    g.addColorStop(1, '#0a0e1a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (this.screen === 'attract') { this._renderAttract(ctx); return; }
    if (this.screen === 'score') { this._renderScore(ctx); return; }

    // ---- playing ----
    this._renderHud(ctx);
    for (i = 0; i < this.targets.length; i++) {
      t = this.targets[i];
      var ageFrac = (this.timeMs - t.bornAt) / t.lifeMs;
      ctx.globalAlpha = ageFrac > 0.8 ? 1 - (ageFrac - 0.8) * 4 : 1; // blink out
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fillStyle = 'hsl(' + t.hue + ', 90%, 55%)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'hsl(' + t.hue + ', 100%, 80%)';
      ctx.stroke();
      // inner ring shows remaining life
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // particles
    for (i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      ctx.globalAlpha = Math.max(0, p.life / 500);
      ctx.fillStyle = 'hsl(' + p.hue + ', 95%, 65%)';
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    // floaters
    ctx.textAlign = 'center';
    ctx.font = 'bold 20px system-ui, sans-serif';
    for (i = 0; i < this.floaters.length; i++) {
      var f = this.floaters[i];
      ctx.globalAlpha = Math.max(0, f.life / 700);
      ctx.fillStyle = 'hsl(' + f.hue + ', 100%, 75%)';
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    // phase banner
    if (this.phase === 3 && this.timeMs < 43000) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillStyle = '#ff5a3c';
      ctx.fillText('CLUTCH ROUND', W / 2, H / 2 - 40);
    }
  };

  FlickFrenzy.prototype._renderHud = function (ctx) {
    // top bar
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 0, W, 64);
    // timer bar
    var frac = this.timeLeftMs / ROUND_MS;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(24, 46, W - 48, 8);
    ctx.fillStyle = frac > 0.33 ? '#22d3ee' : '#ff5a3c';
    ctx.fillRect(24, 46, (W - 48) * frac, 8);
    // timer text
    ctx.textAlign = 'left';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText((this.timeLeftMs / 1000).toFixed(1) + 's', 24, 34);
    // score
    ctx.textAlign = 'center';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText(String(this.score), W / 2, 36);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#9aa3c0';
    ctx.fillText('SCORE', W / 2, 14);
    // combo
    ctx.textAlign = 'right';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillStyle = this.combo >= 4 ? '#fbbf24' : '#ffffff';
    ctx.fillText(this.combo > 1 ? 'COMBO x' + this.comboMult().toFixed(2) : 'COMBO —', W - 24, 34);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#9aa3c0';
    ctx.fillText(this.phase === 3 ? 'CLUTCH' : 'PHASE ' + this.phase, W - 24, 14);
  };

  FlickFrenzy.prototype._renderAttract = function (ctx) {
    var i, a;
    for (i = 0; i < this.ambient.length; i++) {
      a = this.ambient[i];
      var age = (this.ambientTimeMs / 2400 + i / this.ambient.length) % 1;
      var radius = a.r0 * (1 - 0.5 * age);
      var hue = [187, 315, 45, 187, 12][i % 5];
      ctx.globalAlpha = a.alpha * Math.min(1, (1 - age) * 5);
      ctx.beginPath();
      ctx.arc(a.x, a.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'hsl(' + hue + ', 90%, 55%)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'hsl(' + hue + ', 100%, 80%)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(a.x, a.y, radius * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText('FLICK FRENZY', W / 2, 150);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('60-SECOND AIM GAUNTLET', W / 2, 186);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = '#c6cde6';
    ctx.fillText('Targets pop, shrink and drift. Click or tap before they vanish.', W / 2, 222);
    ctx.fillText('Combos multiply your score. Survive the CLUTCH round.', W / 2, 246);

    var board = this.loadBoard();
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('LOCAL LEADERBOARD', W / 2, 292);
    ctx.font = '16px system-ui, sans-serif';
    if (board.length === 0) {
      ctx.fillStyle = '#9aa3c0';
      ctx.fillText('No scores yet — be the first.', W / 2, 318);
    } else {
      for (i = 0; i < Math.min(5, board.length); i++) {
        ctx.fillStyle = i === 0 ? '#fbbf24' : '#e6eaf7';
        ctx.fillText((i + 1) + '.  ' + board[i].name + '   ' + board[i].score + ' pts   (' + board[i].acc + '%)', W / 2, 318 + i * 24);
      }
    }

    // pulsing start prompt
    var pulse = 0.6 + 0.4 * Math.sin(this.ambientTimeMs / 300);
    ctx.globalAlpha = pulse;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CLICK / TAP OR ENTER TO START', W / 2, 478);
    ctx.globalAlpha = 1;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#9aa3c0';
    ctx.fillText('R = instant reset  ·  M = sound  ·  F = fullscreen', W / 2, 510);
  };

  FlickFrenzy.prototype._renderScore = function (ctx) {
    var s = this.statsSummary();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText("TIME'S UP", W / 2, 56);
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('GRADE ' + s.grade, 760, 56);
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(String(s.score) + ' PTS', W / 2, 122);
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = '#e6eaf7';
    var acc = 'Accuracy ' + s.accuracy + '%   ·   Hits ' + s.hits + '/' + s.shots;
    ctx.fillText(acc, W / 2, 154);
    ctx.fillText('Max combo x' + (1 + 0.25 * Math.min(s.maxCombo, 8)).toFixed(2) +
      '   ·   Best flick ' + s.bestFlick + ' px' +
      '   ·   Fastest hit ' + (s.fastestReactionMs === null ? '—' : s.fastestReactionMs + ' ms'), W / 2, 180);

    // per-phase breakdown
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('PER-PHASE', W / 2, 214);
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillStyle = '#c6cde6';
    var labels = ['Phase 1 (0–20s)', 'Phase 2 (20–40s)', 'Phase 3 CLUTCH (40–60s)'];
    for (var i = 0; i < 3; i++) {
      var ps = s.phaseStats[i];
      var pAcc = ps.shots ? Math.round(ps.hits / ps.shots * 100) : 0;
      ctx.fillText(labels[i] + ':  ' + ps.hits + ' hits / ' + ps.shots + ' shots  (' + pAcc + '%)', W / 2, 238 + i * 22);
    }

    // heatmap (12 x 7 cells over the playfield)
    var cols = 12, rows = 7;
    var cellW = (SPAWN.maxX - SPAWN.minX) / cols;
    var cellH = (SPAWN.maxY - SPAWN.minY) / rows;
    var grid = [];
    for (var r = 0; r < rows; r++) { grid.push(new Array(cols).fill(0)); }
    for (var h = 0; h < this.hitLog.length; h++) {
      var hx = clamp(Math.floor((this.hitLog[h].x - SPAWN.minX) / cellW), 0, cols - 1);
      var hy = clamp(Math.floor((this.hitLog[h].y - SPAWN.minY) / cellH), 0, rows - 1);
      grid[hy][hx]++;
    }
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('HIT HEATMAP', W / 2, 322);
    for (var ry = 0; ry < rows; ry++) {
      for (var cx = 0; cx < cols; cx++) {
        var wgt = grid[ry][cx];
        if (wgt > 0) {
          ctx.globalAlpha = clamp(0.25 + wgt * 0.2, 0, 0.9);
          ctx.fillStyle = '#ff7a1a';
          ctx.beginPath();
          ctx.arc(SPAWN.minX + (cx + 0.5) * cellW, 336 + (ry + 0.5) * (156 / rows), 5 + Math.min(wgt, 5) * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#9aa3c0';
    ctx.fillText('Enter your initials below to save your score.  R = play again instantly.', W / 2, 512);
  };

  // Expose
  FlickFrenzy.W = W;
  FlickFrenzy.H = H;
  FlickFrenzy.ROUND_MS = ROUND_MS;
  FlickFrenzy.BOARD_KEY = BOARD_KEY;
  FlickFrenzy.createRng = mulberry32;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FlickFrenzy;
  }
  global.FlickFrenzy = FlickFrenzy;
})(typeof globalThis !== 'undefined' ? globalThis : this);
