"use strict";

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);
const app = $("app");
const stage = $("stage");

const T = 40; // tile size in map units; the canvas is scaled so the map fills the stage
const LONG = 16;
const SHORT = 11;
const MAX_WAVE = 20;
const MAX_LEVEL = 3;
const START_GOLD = 150;
const START_LIVES = 20;
const SELL_RATE = 0.7;
const EMBER_FULL = 100;
const EMBER_PER_KILL = 3;
const BURST_SPEED = 620;
const BURN_TIME = 3;
const CHILL_AREA = 46;
const MIN_TEXT_PX = 12;
const BEST_KEY = "ember-keep.best";
const BEST_LIVES_KEY = "ember-keep.bestLives";
const MUTE_KEY = "ember-keep.muted";

// ---------- map ----------
// Path corners in tile coordinates for a wide map; the first and last points sit just off it.
// In a tall window the same map is mirrored along its diagonal (columns and rows swap), so the
// road runs top to bottom and nothing about the simulation changes.
const WAYPOINTS = [[-1, 2], [3, 2], [3, 8], [8, 8], [8, 2], [12, 2], [12, 7], [16, 7]];
let tall = null;
let COLS, ROWS, W, H, pathCells, pathPts, segLen, pathLength, goal, keep;

function buildPath() {
  COLS = tall ? SHORT : LONG;
  ROWS = tall ? LONG : SHORT;
  W = COLS * T;
  H = ROWS * T;
  const corners = WAYPOINTS.map(([c, r]) => (tall ? [r, c] : [c, r]));
  pathCells = new Set();
  for (let k = 0; k < corners.length - 1; k++) {
    let [c, r] = corners[k];
    const [c1, r1] = corners[k + 1];
    const dc = Math.sign(c1 - c), dr = Math.sign(r1 - r);
    for (;;) {
      if (c >= 0 && c < COLS && r >= 0 && r < ROWS) pathCells.add(r * COLS + c);
      if (c === c1 && r === r1) break;
      c += dc;
      r += dr;
    }
  }
  pathPts = corners.map(([c, r]) => ({ x: c * T + T / 2, y: r * T + T / 2 }));
  segLen = pathPts.slice(1).map((p, k) => Math.hypot(p.x - pathPts[k].x, p.y - pathPts[k].y));
  pathLength = segLen.reduce((a, b) => a + b, 0);
  goal = pathLength - T; // the keep stands on the last tile of the road
  keep = pointAt(goal);
}

function pointAt(d) {
  for (let k = 0; k < segLen.length; k++) {
    if (d <= segLen[k]) {
      const a = pathPts[k], b = pathPts[k + 1], f = d / segLen[k];
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    d -= segLen[k];
  }
  return pathPts[pathPts.length - 1];
}

// ---------- definitions ----------
const TOWERS = {
  arrow: { name: "Archer", cost: 50, range: 110, rate: 0.5, dmg: 14, speed: 480, color: "#f4d35e", blurb: "fast single shots", perk: "Twin shot", perkText: "hits two foes at once" },
  cannon: { name: "Cannon", cost: 100, range: 100, rate: 1.4, dmg: 36, speed: 300, splash: 55, color: "#ee964b", blurb: "slow blast that hits a group and cracks armor", perk: "Scorch", perkText: "blasts set foes on fire" },
  frost: { name: "Frost", cost: 75, range: 90, rate: 0.8, dmg: 6, speed: 380, slow: 0.45, slowTime: 1.6, color: "#7ad3ff", blurb: "slows what it hits", perk: "Deep freeze", perkText: "chills a whole group" },
};
const TOWER_KEYS = ["arrow", "cannon", "frost"];

// armor is taken off every hit, so many small hits do little to a Brute.
const ENEMIES = {
  grunt: { name: "Grunt", hp: 40, speed: 48, reward: 6, color: "#d1495b", r: 10, dmg: 1, armor: 0 },
  runner: { name: "Runner", hp: 24, speed: 92, reward: 5, color: "#edae49", r: 8, dmg: 1, armor: 0 },
  tank: { name: "Brute", hp: 170, speed: 30, reward: 15, color: "#8d6a9f", r: 14, dmg: 2, armor: 5 },
  boss: { name: "Warlord", hp: 700, speed: 26, reward: 100, color: "#5b2a86", r: 18, dmg: 10, armor: 8 },
};

function towerStats(t) {
  const b = TOWERS[t.type];
  const l = t.level - 1;
  return {
    range: b.range * (1 + 0.12 * l),
    rate: b.rate * Math.pow(0.85, l),
    dmg: b.dmg * Math.pow(1.6, l),
    splash: b.splash || 0,
    slow: b.slow ? Math.min(0.7, b.slow + 0.08 * l) : 0,
    slowTime: b.slowTime || 0,
  };
}
const upgradeCost = (t) => Math.round(TOWERS[t.type].cost * (t.level === 1 ? 0.9 : 1.4));
// Gold spent since the last wave started comes back in full, so a misplaced tower can be undone.
const sellValue = (t) => t.fresh + Math.floor((t.spent - t.fresh) * SELL_RATE);

const waveKind = (n) => (n % 10 === 0 ? "Warlord" : n % 5 === 4 ? "Rush" : n % 5 === 2 && n >= 7 ? "Siege" : "");

function buildWave(n) {
  const kind = waveKind(n);
  const list = [];
  for (let i = 0; i < 6 + n * 2; i++) {
    const r = (i * 7 + n * 3) % 10;
    let type = "grunt";
    if (kind === "Rush") type = r < 7 ? "runner" : "grunt";
    else if (kind === "Siege") type = r < 4 ? "tank" : "grunt";
    else {
      if (n >= 3 && r < 3) type = "runner";
      if (n >= 5 && r >= 8) type = "tank";
    }
    list.push(type);
  }
  if (kind === "Warlord") list.splice(list.length >> 1, 0, "boss");
  return list;
}
// Health grows gently for ten waves, then an extra term makes the second half a real climb.
const hpScale = (n) => 1 + 0.25 * (n - 1) + 0.025 * (n - 1) ** 2 + 0.12 * Math.max(0, n - 10) ** 2;

// ---------- sound ----------
// Everything is synthesized. The context is created on the first input, as browsers require.
let ac = null;
let master = null;
let noiseBuf = null;
let muted = false;
const lastPlayed = {};
try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch { /* storage blocked */ }

function audioOn() {
  if (ac) { if (ac.state === "suspended") ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = 0.6;
  master.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

function tone(freq, dur, o = {}) {
  const t0 = ac.currentTime + (o.at || 0);
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = o.type || "triangle";
  osc.frequency.setValueAtTime(freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
  g.gain.setValueAtTime(o.vol || 0.15, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, o = {}) {
  const t0 = ac.currentTime + (o.at || 0);
  const src = ac.createBufferSource();
  const filter = ac.createBiquadFilter();
  const g = ac.createGain();
  src.buffer = noiseBuf;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(o.cut || 1200, t0);
  if (o.cutTo) filter.frequency.exponentialRampToValueAtTime(o.cutTo, t0 + dur);
  g.gain.setValueAtTime(o.vol || 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  arrow: () => tone(900, 0.05, { type: "square", vol: 0.025, to: 500 }),
  frost: () => tone(1500, 0.09, { type: "sine", vol: 0.04, to: 700 }),
  cannon: () => { noise(0.22, { vol: 0.16, cut: 700, cutTo: 120 }); tone(110, 0.18, { vol: 0.12, to: 45 }); },
  kill: () => tone(330, 0.08, { type: "square", vol: 0.04, to: 660 }),
  leak: () => { tone(160, 0.35, { type: "sawtooth", vol: 0.16, to: 50 }); noise(0.3, { vol: 0.14, cut: 400 }); },
  build: () => { tone(220, 0.07, { vol: 0.14 }); tone(330, 0.1, { vol: 0.12, at: 0.06 }); },
  upgrade: () => [392, 523, 659].forEach((f, i) => tone(f, 0.12, { vol: 0.11, at: i * 0.07 })),
  sell: () => { tone(880, 0.06, { vol: 0.08 }); tone(1320, 0.12, { vol: 0.07, at: 0.05 }); },
  deny: () => tone(140, 0.12, { type: "square", vol: 0.05 }),
  wave: () => { tone(196, 0.4, { type: "sawtooth", vol: 0.07 }); tone(294, 0.5, { type: "sawtooth", vol: 0.06, at: 0.14 }); },
  clear: () => [523, 659, 784].forEach((f, i) => tone(f, 0.16, { vol: 0.1, at: i * 0.09 })),
  ready: () => { tone(660, 0.12, { vol: 0.09 }); tone(990, 0.25, { vol: 0.09, at: 0.1 }); },
  burst: () => { noise(1.1, { vol: 0.3, cut: 300, cutTo: 3000 }); tone(70, 0.9, { type: "sawtooth", vol: 0.14, to: 220 }); },
  boss: () => { noise(0.7, { vol: 0.28, cut: 900, cutTo: 80 }); tone(90, 0.6, { vol: 0.2, to: 30 }); },
  won: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { vol: 0.12, at: i * 0.13 })),
  lost: () => [330, 262, 196, 131].forEach((f, i) => tone(f, 0.4, { type: "sawtooth", vol: 0.08, at: i * 0.2 })),
};

// gap stops one sound from stacking on itself when many things happen in the same frame.
function sfx(name, gap = 0.04) {
  if (!ac || muted || ac.state !== "running") return;
  if (ac.currentTime - (lastPlayed[name] ?? -1) < gap) return;
  lastPlayed[name] = ac.currentTime;
  SOUNDS[name]();
}

function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* storage blocked */ }
}

// ---------- state ----------
let phase = "title"; // title | build | wave | won | lost
let gold, lives, wave, towers, enemies, shots, effects, queue, spawnT, ember, burst, kills, leaks;
let buildType = null;
let selected = null;
let hover = null; // { c, r, kbd } - the tile under the mouse or the keyboard cursor
let speed = 1;
let shake = 0;
let clock = 0;
let toast = { text: "", t: 0 };
let best = 0;
let bestLives = 0;
try {
  best = Number(localStorage.getItem(BEST_KEY)) || 0;
  bestLives = Number(localStorage.getItem(BEST_LIVES_KEY)) || 0;
} catch { /* storage blocked */ }

function reset() {
  gold = START_GOLD;
  lives = START_LIVES;
  wave = 0;
  towers = [];
  enemies = [];
  shots = [];
  effects = [];
  queue = [];
  spawnT = 0;
  ember = 0;
  burst = null;
  kills = 0;
  leaks = 0;
  buildType = null;
  selected = null;
  toast.t = 0;
}

function startGame() {
  reset();
  phase = "build";
  hideOverlay();
}

function startWave() {
  if (phase !== "build") return;
  wave++;
  queue = buildWave(wave);
  spawnT = 0;
  for (const t of towers) t.fresh = 0;
  phase = "wave";
  sfx(waveKind(wave) === "Warlord" ? "boss" : "wave");
  if (waveKind(wave)) floatText(`${waveKind(wave)} wave`, W / 2, H / 2, "#ffb36b", 1.6, 24);
}

function say(text) { toast = { text, t: 1.8 }; }
function towerAt(c, r) { return towers.find((t) => t.c === c && t.r === r); }
function inMap(c, r) { return c >= 0 && r >= 0 && c < COLS && r < ROWS; }
function canBuild(c, r) { return inMap(c, r) && !pathCells.has(r * COLS + c) && !towerAt(c, r); }

function place(c, r) {
  const def = TOWERS[buildType];
  if (!canBuild(c, r)) { say("Towers stand on grass, not on the road."); sfx("deny"); return; }
  if (gold < def.cost) { say(`Not enough gold for ${def.name} (${def.cost}).`); sfx("deny"); return; }
  gold -= def.cost;
  const t = { type: buildType, c, r, x: c * T + T / 2, y: r * T + T / 2, level: 1, spent: def.cost, fresh: def.cost, cd: 0, angle: -Math.PI / 2, kick: 0 };
  towers.push(t);
  effects.push({ kind: "range", x: t.x, y: t.y, r: def.range, t: 0.7 });
  sfx("build");
  if (gold < def.cost) buildType = null; // nothing left to place with this tool
}

function upgrade() {
  if (!selected || selected.level >= MAX_LEVEL) return;
  const cost = upgradeCost(selected);
  if (gold < cost) { say(`Not enough gold to upgrade (${cost}).`); sfx("deny"); return; }
  gold -= cost;
  selected.spent += cost;
  selected.fresh += cost;
  selected.level++;
  effects.push({ kind: "ring", x: selected.x, y: selected.y, t: 0.5, color: TOWERS[selected.type].color });
  if (selected.level === MAX_LEVEL) floatText(TOWERS[selected.type].perk, selected.x, selected.y - 22, "#ffe08a", 1.2);
  sfx("upgrade");
}

function sell() {
  if (!selected) return;
  gold += sellValue(selected);
  floatText(`+${sellValue(selected)}`, selected.x, selected.y, "#ffd166");
  towers = towers.filter((t) => t !== selected);
  selected = null;
  sfx("sell");
}

function fireBurst() {
  if (phase !== "wave" || ember < EMBER_FULL || burst) return;
  ember = 0;
  burst = { r: 0, hit: new Set() };
  shake = Math.max(shake, 0.35);
  sfx("burst");
}

// ---------- simulation ----------
function floatText(text, x, y, color, t = 0.8, size = 15) { effects.push({ kind: "text", text, x, y, color, t, size }); }

function sparks(x, y, color, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (40 + Math.random() * 90) * power;
    effects.push({ kind: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.3 + Math.random() * 0.3, color });
  }
}

// pierce skips armor: fire (burning and the ember burst) does.
function damage(e, amount, pierce) {
  if (e.dead) return;
  e.hp -= pierce ? amount : Math.max(1, amount - e.armor);
  e.flash = 0.08;
  if (e.hp > 0) return;
  e.dead = true;
  kills++;
  gold += e.reward;
  if (!burst && ember < EMBER_FULL) {
    ember = Math.min(EMBER_FULL, ember + EMBER_PER_KILL);
    if (ember >= EMBER_FULL) sfx("ready");
  }
  floatText(`+${e.reward}`, e.x, e.y - 12, "#ffd166");
  if (e.type === "boss") {
    sparks(e.x, e.y, e.color, 40, 1.8);
    sparks(e.x, e.y, "#ffb36b", 20, 1.4);
    effects.push({ kind: "boom", x: e.x, y: e.y, r: 70, t: 0.5 });
    shake = Math.max(shake, 0.5);
    sfx("boss");
  } else {
    sparks(e.x, e.y, e.color, 8);
    sfx("kill", 0.06);
  }
}

function ignite(e, dps) {
  e.burnDps = e.burnT > 0 ? Math.max(e.burnDps, dps) : dps;
  e.burnT = BURN_TIME;
}

function chill(e, amount, time) {
  e.slowAmt = e.slowT > 0 ? Math.max(e.slowAmt, amount) : amount;
  e.slowT = time;
}

function spawnEnemy(type) {
  const def = ENEMIES[type];
  const hp = Math.round(def.hp * hpScale(wave));
  const p = pointAt(0);
  enemies.push({ type, ...def, hp, maxHp: hp, d: 0, x: p.x, y: p.y, slowT: 0, slowAmt: 0, burnT: 0, burnDps: 0, flash: 0, dead: false });
}

function step(dt) {
  if (phase === "wave") {
    spawnT -= dt;
    if (queue.length && spawnT <= 0) {
      spawnEnemy(queue.shift());
      spawnT = Math.max(0.35, 0.9 - wave * 0.025);
    }
  }

  for (const e of enemies) {
    e.flash = Math.max(0, e.flash - dt);
    e.slowT = Math.max(0, e.slowT - dt);
    if (e.burnT > 0) {
      e.burnT -= dt;
      damage(e, e.burnDps * dt, true);
      if (Math.random() < dt * 8) effects.push({ kind: "spark", x: e.x, y: e.y - e.r, vx: (Math.random() - 0.5) * 20, vy: -40, t: 0.35, color: "#ffb36b" });
      if (e.dead) continue;
    }
    e.d += e.speed * (e.slowT > 0 ? 1 - e.slowAmt : 1) * dt;
    if (e.d >= goal) {
      e.dead = true;
      leaks++;
      lives = Math.max(0, lives - e.dmg);
      effects.push({ kind: "ring", x: keep.x, y: keep.y, t: 0.5, color: "#ff4d4d" });
      floatText(`-${e.dmg}`, keep.x, keep.y - 30, "#ff6b6b", 1);
      shake = Math.max(shake, e.type === "boss" ? 0.6 : 0.25);
      sfx("leak", 0.12);
      continue;
    }
    const p = pointAt(e.d);
    e.x = p.x;
    e.y = p.y;
  }

  if (burst) {
    burst.r += BURST_SPEED * dt;
    for (const e of enemies) {
      if (e.dead || burst.hit.has(e) || Math.hypot(e.x - keep.x, e.y - keep.y) > burst.r) continue;
      burst.hit.add(e);
      // A share of full health, so the burst stays useful in late waves without deleting the Warlord.
      const hit = e.type === "boss" ? e.maxHp * 0.1 : 20 + e.maxHp * 0.35;
      damage(e, hit, true);
      if (!e.dead) ignite(e, hit * 0.1);
    }
    if (burst.r > Math.hypot(W, H)) burst = null;
  }

  for (const t of towers) {
    const s = towerStats(t);
    t.cd -= dt;
    t.kick = Math.max(0, t.kick - dt * 6);
    // Aim at whoever is furthest along the road - the one about to reach the keep. Frost looks
    // for a foe that is not slowed yet first; a level 3 archer also takes the runner-up.
    let target = null, second = null;
    const wantFresh = t.type === "frost";
    for (const e of enemies) {
      if (e.dead || Math.hypot(e.x - t.x, e.y - t.y) > s.range) continue;
      let better = !target;
      if (target) better = wantFresh && (e.slowT > 0) !== (target.slowT > 0) ? target.slowT > 0 : e.d > target.d;
      if (better) { second = target; target = e; }
      else if (!second || e.d > second.d) second = e;
    }
    if (!target) continue;
    t.angle = Math.atan2(target.y - t.y, target.x - t.x);
    if (t.cd > 0) continue;
    t.cd = s.rate;
    t.kick = 1;
    const top = t.level === MAX_LEVEL;
    for (const aim of top && t.type === "arrow" && second ? [target, second] : [target]) {
      shots.push({
        x: t.x + Math.cos(t.angle) * 14, y: t.y + Math.sin(t.angle) * 14,
        target: aim, tx: aim.x, ty: aim.y, speed: TOWERS[t.type].speed,
        dmg: s.dmg, splash: s.splash, slow: s.slow, slowTime: s.slowTime, type: t.type, top,
      });
    }
    sfx(t.type, t.type === "cannon" ? 0.08 : 0.05);
  }

  for (const sh of shots) {
    if (!sh.target.dead) { sh.tx = sh.target.x; sh.ty = sh.target.y; }
    const dx = sh.tx - sh.x, dy = sh.ty - sh.y;
    const dist = Math.hypot(dx, dy);
    const stepLen = sh.speed * dt;
    if (dist > stepLen) {
      sh.x += (dx / dist) * stepLen;
      sh.y += (dy / dist) * stepLen;
      continue;
    }
    sh.done = true;
    if (sh.splash) {
      for (const e of enemies) {
        if (e.dead || Math.hypot(e.x - sh.tx, e.y - sh.ty) > sh.splash) continue;
        damage(e, sh.dmg);
        if (sh.top && !e.dead) ignite(e, sh.dmg * 0.25);
      }
      effects.push({ kind: "boom", x: sh.tx, y: sh.ty, r: sh.splash, t: 0.35 });
    } else if (!sh.target.dead) {
      damage(sh.target, sh.dmg);
      if (sh.slow) {
        for (const e of enemies) {
          if (e === sh.target || (sh.top && !e.dead && Math.hypot(e.x - sh.tx, e.y - sh.ty) <= CHILL_AREA)) chill(e, sh.slow, sh.slowTime);
        }
        if (sh.top) effects.push({ kind: "frost", x: sh.tx, y: sh.ty, r: CHILL_AREA, t: 0.3 });
      }
    }
  }

  enemies = enemies.filter((e) => !e.dead);
  shots = shots.filter((s) => !s.done);

  if (lives <= 0 && phase !== "lost") {
    endGame("lost");
  } else if (phase === "wave" && !queue.length && !enemies.length) {
    const bonus = 10 + wave * 2;
    gold += bonus;
    floatText(`Wave ${wave} held  +${bonus}`, W / 2, H / 2, "#ffd166", 1.4, 20);
    if (wave >= MAX_WAVE) endGame("won");
    else { phase = "build"; sfx("clear"); }
  }
}

function stepEffects(dt) {
  for (const fx of effects) {
    fx.t -= dt;
    if (fx.kind === "text") fx.y -= 30 * dt;
    if (fx.kind === "spark") { fx.x += fx.vx * dt; fx.y += fx.vy * dt; }
  }
  effects = effects.filter((fx) => fx.t > 0);
}

function endGame(result) {
  phase = result;
  burst = null;
  buildType = null;
  selected = null;
  const reached = result === "won" ? MAX_WAVE : wave - 1;
  const record = reached > best || (result === "won" && lives > bestLives);
  if (reached > best) best = reached;
  if (result === "won" && lives > bestLives) bestLives = lives;
  try {
    localStorage.setItem(BEST_KEY, String(best));
    localStorage.setItem(BEST_LIVES_KEY, String(bestLives));
  } catch { /* storage blocked */ }
  sfx(result);
  showOverlay(result, record);
}

// ---------- overlay (start and end screens) ----------
function bestLine() {
  if (!best) return "";
  return best >= MAX_WAVE ? `Best: all ${MAX_WAVE} waves held with ${bestLives} flame left` : `Best: ${best} of ${MAX_WAVE} waves held`;
}

function showOverlay(kind, record) {
  const list = $("ov-list");
  list.textContent = "";
  let items = [];
  $("ov-title").className = kind === "lost" ? "lost" : "";
  if (kind === "title") {
    $("ov-title").textContent = "Ember Keep";
    $("ov-text").textContent = `Hold the keep for ${MAX_WAVE} waves. Every foe that reaches it dims the flame.`;
    items = [
      "Pick a tower, then tap grass beside the road to build it.",
      "Tap a tower to upgrade or sell it. Level 3 unlocks its special.",
      "Kills charge the Ember burst: a wall of fire from the keep.",
    ];
    $("ov-btn").textContent = "Start";
  } else {
    const won = kind === "won";
    $("ov-title").textContent = won ? "The keep stands" : "The flame is out";
    $("ov-text").textContent = won
      ? (lives === START_LIVES ? "A flawless defense: not one foe reached the keep." : `All ${MAX_WAVE} waves held with ${lives} of ${START_LIVES} flame left.`)
      : `The keep fell on wave ${wave} of ${MAX_WAVE}.`;
    items = [`Foes defeated: ${kills}`, `Foes that got through: ${leaks}`, `Towers standing: ${towers.length}`];
    $("ov-btn").textContent = "Play again";
  }
  for (const text of items) list.appendChild(document.createElement("li")).textContent = text;
  $("ov-best").textContent = (record ? "New record. " : "") + bestLine();
  $("overlay").hidden = false;
  $("ov-btn").focus({ preventScroll: true });
}

function hideOverlay() {
  $("overlay").hidden = true;
  $("ov-btn").blur();
}

// ---------- layout ----------
// The stage is whatever the CSS grid leaves for the map. Pick the map orientation that gives
// bigger tiles there, and when it changes, mirror everything that has a position.
function setLayout(nextTall) {
  if (nextTall === tall) return;
  const first = tall === null;
  tall = nextTall;
  buildPath();
  canvas.dataset.layout = tall ? "tall" : "wide";
  if (first) return;
  const swap = (o, a, b) => { const v = o[a]; o[a] = o[b]; o[b] = v; };
  for (const t of towers) { swap(t, "c", "r"); swap(t, "x", "y"); t.angle = Math.PI / 2 - t.angle; }
  for (const e of enemies) swap(e, "x", "y");
  for (const s of shots) { swap(s, "x", "y"); swap(s, "tx", "ty"); }
  for (const fx of effects) { swap(fx, "x", "y"); swap(fx, "vx", "vy"); }
  if (hover) swap(hover, "c", "r");
}

// The canvas covers the whole stage. The map sits in its middle and the space around it is
// drawn as more grass, so there are no empty bars whatever shape the window has.
const view = { tile: T, offX: 0, offY: 0, dpr: 1 }; // tile and offsets in CSS pixels
function fit() {
  const box = stage.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const wideTile = Math.min(box.width / LONG, box.height / SHORT);
  const tallTile = Math.min(box.width / SHORT, box.height / LONG);
  setLayout(tallTile > wideTile);
  view.tile = Math.max(8, Math.floor(Math.max(wideTile, tallTile)));
  view.offX = Math.round((box.width - COLS * view.tile) / 2);
  view.offY = Math.round((box.height - ROWS * view.tile) / 2);
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(box.width * view.dpr);
  canvas.height = Math.round(box.height * view.dpr);
}
addEventListener("resize", fit);
if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);

// ---------- input ----------
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    c: Math.floor((e.clientX - rect.left - view.offX) / view.tile),
    r: Math.floor((e.clientY - rect.top - view.offY) / view.tile),
  };
}

function actOnCell(c, r) {
  if (phase !== "build" && phase !== "wave") return;
  const t = towerAt(c, r);
  if (t) { selected = t; buildType = null; }
  // The build tool stays active so several towers can be placed in a row.
  else if (buildType) place(c, r);
  else selected = null;
}

// A finger has no hover, so the build preview follows the mouse only.
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const cell = cellFromEvent(e);
  hover = inMap(cell.c, cell.r) ? cell : null;
});
canvas.addEventListener("pointerleave", () => { if (hover && !hover.kbd) hover = null; });
canvas.addEventListener("pointerdown", (e) => {
  audioOn();
  const { c, r } = cellFromEvent(e);
  hover = e.pointerType === "mouse" && inMap(c, r) ? { c, r } : null;
  // A tap on the grass around the map only puts away the selection.
  if (inMap(c, r)) actOnCell(c, r);
  else selected = null;
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

function chooseBuild(type) {
  buildType = buildType === type ? null : type;
  selected = null;
}

function toggleSpeed() { speed = speed === 3 ? 1 : speed + 1; }
function overlayAction() { audioOn(); startGame(); }

document.querySelectorAll(".build").forEach((btn) => btn.addEventListener("click", () => chooseBuild(btn.dataset.type)));
$("upg").addEventListener("click", upgrade);
$("sell").addEventListener("click", sell);
$("done").addEventListener("click", () => { selected = null; });
$("wave-btn").addEventListener("click", startWave);
$("ember-btn").addEventListener("click", fireBurst);
$("speed-btn").addEventListener("click", toggleSpeed);
$("mute-btn").addEventListener("click", toggleMute);
$("ov-btn").addEventListener("click", overlayAction);

document.addEventListener("click", (e) => {
  audioOn();
  // Drop focus after a pointer click so Space and Enter go to the game instead of the button.
  const b = e.target.closest("button");
  if (b && e.detail > 0) b.blur();
});

const ARROWS = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  audioOn();
  const k = e.key.toLowerCase();
  if (k === "m") { if (!e.repeat) toggleMute(); return; }
  if (!$("overlay").hidden) {
    // A focused button handles Enter and Space by itself.
    if ((k === "enter" || k === " ") && document.activeElement !== $("ov-btn")) { e.preventDefault(); overlayAction(); }
    return;
  }
  if (ARROWS[k]) {
    e.preventDefault();
    const [dc, dr] = ARROWS[k];
    const from = hover || { c: COLS >> 1, r: ROWS >> 1 };
    hover = { c: Math.max(0, Math.min(COLS - 1, from.c + dc)), r: Math.max(0, Math.min(ROWS - 1, from.r + dr)), kbd: true };
    return;
  }
  if (e.repeat) return;
  if (k >= "1" && k <= "3") chooseBuild(TOWER_KEYS[Number(k) - 1]);
  else if (document.activeElement.tagName === "BUTTON" && (k === " " || k === "enter")) return; // the button takes it
  else if (k === " ") { e.preventDefault(); startWave(); }
  else if (k === "enter") { if (hover) actOnCell(hover.c, hover.r); }
  else if (k === "escape" || k === "x") { buildType = null; selected = null; }
  else if (k === "u") upgrade();
  else if (k === "s") sell();
  else if (k === "e") fireBurst();
  else if (k === "f") toggleSpeed();
});

// ---------- UI ----------
const uiCache = new Map();
// The DOM is only touched when a value really changes; this runs every frame.
function put(key, value, apply) {
  if (uiCache.get(key) === value) return;
  uiCache.set(key, value);
  apply(value);
}
const text = (id, value) => put(`text:${id}`, String(value), (v) => { $(id).textContent = v; });

function wavePreview(n) {
  const counts = {};
  for (const type of buildWave(n)) counts[type] = (counts[type] || 0) + 1;
  const desc = Object.entries(counts).map(([type, k]) => `${k} ${ENEMIES[type].name}${k > 1 ? "s" : ""}`).join(", ");
  const kind = waveKind(n);
  const note = counts.boss ? " The Warlord shrugs off small hits." : counts.tank && n < 8 ? " Brutes are armored: bring heavy hits." : "";
  return `Next, wave ${n}${kind ? ` (${kind})` : ""}: ${desc}.${note}`;
}

function infoText() {
  if (toast.t > 0) return toast.text;
  if (selected) {
    const s = towerStats(selected);
    const def = TOWERS[selected.type];
    const extra = s.splash ? ", area blast" : s.slow ? `, slows ${Math.round(s.slow * 100)}%` : "";
    const perk = selected.level === MAX_LEVEL ? ` ${def.perk}: ${def.perkText}.` : ` Level ${MAX_LEVEL}: ${def.perk}.`;
    return `${def.name} Lv ${selected.level}: ${Math.round(s.dmg)} damage every ${s.rate.toFixed(2)}s${extra}.${perk}`;
  }
  if (buildType) return `${TOWERS[buildType].name}: ${TOWERS[buildType].blurb}. Tap grass to build; tap the button again to put it away.`;
  if (phase === "build") {
    if (!towers.length && wave === 0) return "Pick a tower below, then tap grass beside the road. The foes follow the road to the keep.";
    if (wave === 0 && gold >= 50) return `You can afford more. Tap a tower to upgrade or sell it. ${wavePreview(1)}`;
    return wavePreview(wave + 1);
  }
  if (phase === "wave") {
    const left = queue.length + enemies.length;
    if (ember >= EMBER_FULL) return `Wave ${wave}: ${left} foes left. The Ember burst is ready: it burns every foe on the map.`;
    return `Wave ${wave}: ${left} foes left. Kills charge the Ember burst.`;
  }
  return "";
}

function updateUi() {
  put("phase", phase, (v) => { app.dataset.phase = v; });
  text("lives", lives);
  text("gold", gold);
  text("wave", wave);
  text("speed-btn", `${speed}x`);
  text("info", infoText());
  put("muted", muted, (v) => { $("mute-btn").classList.toggle("off", v); $("mute-btn").setAttribute("aria-pressed", String(!v)); });

  const playing = phase === "build" || phase === "wave";
  put("sel", Boolean(selected), (v) => {
    document.querySelectorAll(".build").forEach((b) => { b.hidden = v; });
    document.querySelectorAll(".act").forEach((b) => { b.hidden = !v; });
  });
  document.querySelectorAll(".build").forEach((btn) => {
    const type = btn.dataset.type;
    put(`active:${type}`, type === buildType, (v) => btn.classList.toggle("active", v));
    put(`off:${type}`, !playing || (gold < TOWERS[type].cost && type !== buildType), (v) => { btn.disabled = v; });
    put(`hint:${type}`, phase === "build" && wave === 0 && !towers.length && !buildType, (v) => btn.classList.toggle("hint", v));
  });
  if (selected) {
    const maxed = selected.level >= MAX_LEVEL;
    text("upg-cost", maxed ? "max level" : upgradeCost(selected));
    put("off:upg", maxed || gold < upgradeCost(selected), (v) => { $("upg").disabled = v; });
    text("sell-value", `+${sellValue(selected)}`);
  }

  put("off:wave", phase !== "build", (v) => { $("wave-btn").disabled = v; });
  put("wave-t", phase === "wave" ? "Fighting" : "Start", (v) => { $("wave-btn").firstElementChild.textContent = v; });
  text("wave-label", `wave ${phase === "build" || phase === "title" ? wave + 1 : wave}`);
  const pct = Math.floor((ember / EMBER_FULL) * 100);
  put("ember", pct, (v) => { $("ember-btn").style.setProperty("--p", v); });
  const ready = ember >= EMBER_FULL;
  text("ember-label", ready ? (phase === "wave" ? "ready!" : "ready") : `${pct}%`);
  put("ember-ready", ready && phase === "wave", (v) => { $("ember-btn").classList.toggle("ready", v); $("ember-btn").disabled = !v; });
}

// ---------- rendering ----------
function flame(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.quadraticCurveTo(x - w, y - h * 0.5, x, y - h);
  ctx.quadraticCurveTo(x + w, y - h * 0.5, x + w, y);
  ctx.quadraticCurveTo(x, y + w, x - w, y);
  ctx.fill();
}

function drawMap() {
  // Tiles beyond the map edge fill the rest of the stage; they are darker and cannot be built on.
  const padC = Math.ceil(view.offX / view.tile), padR = Math.ceil(view.offY / view.tile);
  for (let r = -padR; r < ROWS + padR; r++) {
    for (let c = -padC; c < COLS + padC; c++) {
      const inside = inMap(c, r);
      const odd = Math.abs(r + c) % 2;
      ctx.fillStyle = inside ? (odd ? "#2f3d22" : "#344425") : (odd ? "#232e1a" : "#27331d");
      ctx.fillRect(c * T, r * T, T + 0.5, T + 0.5);
      // A few tufts, placed by a hash of the tile so they do not flicker or move when the map is mirrored.
      const seed = Math.abs(Math.min(c, r) * 73 + Math.max(c, r) * 151) % 17;
      if (seed < 5 && !(inside && pathCells.has(r * COLS + c))) {
        ctx.fillStyle = "#3d5129";
        ctx.fillRect(c * T + 6 + seed * 5, r * T + 8 + ((seed * 7) % 22), 3, 5);
        ctx.fillRect(c * T + 12 + seed * 4, r * T + 11 + ((seed * 7) % 22), 3, 4);
      }
    }
  }
  // The road comes in from beyond the edge of the stage and ends at the keep.
  const a = pathPts[0], b = pathPts[1], far = 40 * T;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(a.x + Math.sign(a.x - b.x) * far, a.y + Math.sign(a.y - b.y) * far);
    for (let i = 0; i < pathPts.length - 1; i++) ctx.lineTo(pathPts[i].x, pathPts[i].y);
    ctx.lineTo(keep.x, keep.y);
  };
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#4f3d28";
  ctx.lineWidth = T - 2;
  trace();
  ctx.stroke();
  ctx.strokeStyle = "#6b5236";
  ctx.lineWidth = T - 10;
  ctx.stroke();
  // The dashes drift toward the keep to show which way the foes walk.
  ctx.strokeStyle = "#8a6a45";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 10]);
  ctx.lineDashOffset = -clock * 18;
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawKeep() {
  const { x, y } = keep;
  const life = lives / START_LIVES;
  const flick = Math.sin(clock * 11) * 0.08 + Math.sin(clock * 17.3) * 0.05;
  // Glow on the ground: the flame is the life bar.
  const glowR = 26 + 50 * life;
  const glow = ctx.createRadialGradient(x, y, 4, x, y, glowR);
  glow.addColorStop(0, `rgba(255,150,60,${0.1 + 0.3 * life})`);
  glow.addColorStop(1, "rgba(255,150,60,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x - glowR, y - glowR, glowR * 2, glowR * 2);

  ctx.fillStyle = "#6f6156";
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    ctx.fillRect(x + Math.cos(a) * 19 - 4, y + Math.sin(a) * 19 - 4, 8, 8);
  }
  ctx.fillStyle = "#8c7b6b";
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3a2c22";
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fill();
  if (lives > 0) {
    const h = (12 + 22 * life) * (1 + flick);
    flame(x, y + 3, 5 + 4 * life, h, "#ff7a1a");
    flame(x, y + 3, 3 + 2.5 * life, h * 0.62, "#ffd166");
  }
}

function drawRange(x, y, range, ok, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = ok ? "rgba(255,255,255,0.08)" : "rgba(255,60,60,0.12)";
  ctx.strokeStyle = ok ? "rgba(255,255,255,0.35)" : "rgba(255,60,60,0.5)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, range, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawTower(t, ghost) {
  const def = TOWERS[t.type];
  const top = t.level === MAX_LEVEL;
  ctx.save();
  if (ghost) ctx.globalAlpha = 0.55;
  ctx.fillStyle = "#3b302a";
  ctx.fillRect(t.x - 16, t.y - 16, 32, 32);
  ctx.strokeStyle = t === selected ? "#fff" : top ? "#d9a441" : "#5a4a3f";
  ctx.lineWidth = 2;
  ctx.strokeRect(t.x - 16, t.y - 16, 32, 32);
  ctx.translate(t.x, t.y);
  ctx.rotate(t.angle);
  const recoil = (t.kick || 0) * 3;
  ctx.fillStyle = "#1f1915";
  if (t.type === "cannon") ctx.fillRect(-recoil, -5, 17, 10);
  else if (t.type === "arrow") {
    ctx.fillRect(-recoil, -2, 17, 4);
    if (top) { ctx.fillRect(-recoil, -6, 13, 2); ctx.fillRect(-recoil, 4, 13, 2); }
  }
  else ctx.fillRect(-recoil, -3, 14, 6);
  ctx.rotate(-t.angle);
  ctx.fillStyle = def.color;
  ctx.beginPath();
  if (t.type === "frost") { ctx.moveTo(0, -10); ctx.lineTo(9, 0); ctx.lineTo(0, 10); ctx.lineTo(-9, 0); }
  else ctx.arc(0, 0, t.type === "cannon" ? 10 : 8, 0, Math.PI * 2);
  ctx.fill();
  if (top && t.type === "cannon") { ctx.fillStyle = "#ff5a1f"; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = top ? "#ffd166" : "#fff";
  for (let i = 0; i < t.level; i++) {
    ctx.beginPath();
    ctx.arc(-8 + i * 8, 12, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawEnemy(e) {
  const { x, y, r } = e;
  ctx.globalAlpha = Math.min(1, e.d / 30 + 0.15); // fade in at the far end of the road
  ctx.fillStyle = e.flash > 0 ? "#fff" : e.color;
  ctx.beginPath();
  if (e.type === "runner") { ctx.moveTo(x, y - r - 2); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath(); }
  else if (e.type === "tank") ctx.rect(x - r + 2, y - r + 2, r * 2 - 4, r * 2 - 4);
  else ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (e.armor) { ctx.strokeStyle = "#cfc3d8"; ctx.lineWidth = 2.5; ctx.stroke(); }
  if (e.type === "boss") {
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.moveTo(x - 11, y - r + 2); ctx.lineTo(x - 11, y - r - 9); ctx.lineTo(x - 5, y - r - 3); ctx.lineTo(x, y - r - 11);
    ctx.lineTo(x + 5, y - r - 3); ctx.lineTo(x + 11, y - r - 9); ctx.lineTo(x + 11, y - r + 2);
    ctx.fill();
  }
  if (e.slowT > 0) {
    ctx.strokeStyle = "#7ad3ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (e.burnT > 0) flame(x, y - r + 2, 4, 9 + Math.sin(clock * 20 + x) * 2, "#ff9f43");
  ctx.fillStyle = "#fff";
  const ey = e.type === "runner" ? y + r * 0.2 : y - r * 0.3;
  ctx.fillRect(x - r * 0.45, ey, r * 0.25, r * 0.25);
  ctx.fillRect(x + r * 0.2, ey, r * 0.25, r * 0.25);
  if (e.hp < e.maxHp) {
    const w = e.r * 2;
    const top = y - r - (e.type === "boss" ? 18 : 8);
    ctx.fillStyle = "#300";
    ctx.fillRect(x - w / 2, top, w, 4);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? "#7bd88f" : "#ff6b6b";
    ctx.fillRect(x - w / 2, top, w * Math.max(0, e.hp / e.maxHp), 4);
  }
  ctx.globalAlpha = 1;
}

function drawShot(s) {
  ctx.fillStyle = s.type === "cannon" ? (s.top ? "#ff5a1f" : "#1f1915") : TOWERS[s.type].color;
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.type === "cannon" ? 5 : 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawBurst() {
  if (!burst) return;
  const fade = Math.max(0, 1 - burst.r / Math.hypot(W, H));
  ctx.lineWidth = 26;
  ctx.strokeStyle = `rgba(255,120,30,${0.55 * fade + 0.15})`;
  ctx.beginPath();
  ctx.arc(keep.x, keep.y, burst.r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 8;
  ctx.strokeStyle = `rgba(255,225,140,${0.7 * fade + 0.2})`;
  ctx.stroke();
}

function drawEffects() {
  ctx.textAlign = "center";
  for (const fx of effects) {
    if (fx.kind === "boom") {
      ctx.fillStyle = `rgba(255,140,40,${Math.min(1, fx.t * 1.6)})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r * Math.max(0, 1 - fx.t * 2), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "frost") {
      ctx.fillStyle = `rgba(122,211,255,${fx.t * 1.2})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "range") {
      drawRange(fx.x, fx.y, fx.r, true, Math.min(1, fx.t * 2));
    } else if (fx.kind === "ring") {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 34 * Math.max(0, 1 - fx.t * 2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.kind === "spark") {
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      ctx.fillStyle = fx.color;
      ctx.fillRect(fx.x - 2, fx.y - 2, 4, 4);
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      // Sizes are in map units; on a small screen grow them so the text stays readable.
      ctx.font = `bold ${Math.max(fx.size, (MIN_TEXT_PX * T) / view.tile)}px system-ui, sans-serif`;
      // Keep long lines inside the map, whichever way it is turned.
      const half = ctx.measureText(fx.text).width / 2 + 4;
      const x = Math.max(half, Math.min(W - half, fx.x));
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(20,14,10,0.8)";
      ctx.strokeText(fx.text, x, fx.y);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, x, fx.y);
      ctx.globalAlpha = 1;
    }
  }
}

function draw() {
  const scale = (view.tile / T) * view.dpr;
  ctx.setTransform(scale, 0, 0, scale, view.offX * view.dpr, view.offY * view.dpr);
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 22, (Math.random() - 0.5) * shake * 22);
  drawMap();
  if (selected) drawRange(selected.x, selected.y, towerStats(selected).range, true);
  for (const t of towers) drawTower(t, false);
  if (hover && inMap(hover.c, hover.r) && (phase === "build" || phase === "wave")) {
    const x = hover.c * T + T / 2, y = hover.r * T + T / 2;
    if (buildType) {
      const ok = canBuild(hover.c, hover.r) && gold >= TOWERS[buildType].cost;
      drawRange(x, y, TOWERS[buildType].range, ok);
      drawTower({ type: buildType, x, y, level: 1, angle: -Math.PI / 2 }, true);
    }
    if (hover.kbd) {
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.strokeRect(x - T / 2 + 2, y - T / 2 + 2, T - 4, T - 4);
    }
  }
  drawKeep();
  for (const e of enemies) drawEnemy(e);
  for (const s of shots) drawShot(s);
  drawBurst();
  drawEffects();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  clock += dt;
  shake = Math.max(0, shake - dt);
  if (toast.t > 0) toast.t -= dt;
  if (phase === "build" || phase === "wave") {
    // Fast-forward runs whole extra steps, so shots never tunnel past their targets.
    for (let i = 0; i < (phase === "wave" ? speed : 1); i++) step(dt);
  }
  stepEffects(dt);
  // Embers drift up from the keep while its flame is alive.
  if (lives > 0 && Math.random() < dt * 6 * (lives / START_LIVES)) {
    effects.push({ kind: "spark", x: keep.x + (Math.random() - 0.5) * 10, y: keep.y - 12, vx: (Math.random() - 0.5) * 14, vy: -26 - Math.random() * 20, t: 0.9, color: "#ffb36b" });
  }
  updateUi();
  draw();
  requestAnimationFrame(frame);
}

reset();
fit();
showOverlay("title", false);
requestAnimationFrame(frame);
