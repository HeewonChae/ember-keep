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
const MIN_TEXT_PX = 14;
const SPRITE_PX = 2; // map units per sprite pixel, before it is rounded to whole screen pixels
const MAX_PARTICLES = 384;
const POP_TIME = 0.2;
const HIT_FLASH = 0.08;
const BEST_KEY = "ember-keep.best";
const BEST_LIVES_KEY = "ember-keep.bestLives";
const MUTE_KEY = "ember-keep.muted";

// ---------- map ----------
// Path corners in tile coordinates for a wide map; the first and last points sit just off it.
// In a tall window the same map is mirrored along its diagonal (columns and rows swap), so the
// road runs top to bottom and nothing about the simulation changes.
const WAYPOINTS = [[-1, 2], [3, 2], [3, 8], [8, 8], [8, 2], [12, 2], [12, 7], [16, 7]];
let tall = null;
let COLS, ROWS, W, H, pathCells, pathPts, segLen, pathLength, goal, keep, entry;

function buildPath() {
  COLS = tall ? SHORT : LONG;
  ROWS = tall ? LONG : SHORT;
  W = COLS * T;
  H = ROWS * T;
  const corners = WAYPOINTS.map(([c, r]) => (tall ? [r, c] : [c, r]));
  entry = { c: corners[0][0], r: corners[0][1], dc: Math.sign(corners[0][0] - corners[1][0]), dr: Math.sign(corners[0][1] - corners[1][1]) };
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
  grunt: { name: "Grunt", hp: 40, speed: 48, reward: 6, r: 10, dmg: 1, armor: 0 },
  runner: { name: "Runner", hp: 24, speed: 92, reward: 5, r: 8, dmg: 1, armor: 0 },
  tank: { name: "Brute", hp: 170, speed: 30, reward: 15, r: 14, dmg: 2, armor: 5 },
  boss: { name: "Warlord", hp: 700, speed: 26, reward: 100, r: 18, dmg: 10, armor: 8 },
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

// ---------- pixel sprites ----------
// Each foe is a small pixel grid ('.' is empty) drawn once into its own canvas at startup. A dark
// outline is added around the shape, and the last two rows (the legs) swap between two walk frames.
// Every frame also gets a frost-tinted copy (slowed) and a white copy (the flash when hit).
const OUTLINE = "#140c10";
const SPRITES = {
  grunt: {
    stride: 8,
    colors: { r: "#d1495b", d: "#93303f", l: "#f2848f", w: "#ffffff", k: "#1a0f14", h: "#efe2bf", m: "#4a1019" },
    debris: "rdl",
    body: [
      ".h......h.",
      ".hh....hh.",
      "..rrrrrr..",
      ".rllrrrrd.",
      "rlwkrrwkrd",
      "rrwwrrwwrd",
      "rrrrrrrrrd",
      "rrrmmmmrrd",
      ".rrrrrrrd.",
      "..rddddd..",
    ],
    legs: [["..mm..mm..", ".mm....mm."], ["...mm.mm..", "...mm.mm.."]],
  },
  runner: {
    stride: 9,
    colors: { y: "#edae49", o: "#b5761f", l: "#ffd98a", w: "#ffffff", k: "#1a0f14", n: "#6b3a12" },
    debris: "yol",
    body: [
      "y.......y",
      "yy.....yy",
      "yly...yyo",
      ".yyyyyyo.",
      ".ywkyywko",
      ".yyyyyyyo",
      "..yynyyo.",
      "...yyyo..",
      "..oyyyyo.",
    ],
    legs: [[".o.....o.", "o.......o"], ["...o.o...", "...o.o..."]],
  },
  tank: {
    stride: 10,
    colors: { a: "#d8cfe0", A: "#8f84a0", e: "#ff6b6b", p: "#8d6a9f", P: "#5e4470" },
    debris: "pPA",
    body: [
      "...aaaaaaaa...",
      "..aAAAAAAAAa..",
      "..aAeeAAeeAa..",
      "..aAAAAAAAAa..",
      ".ppaaaaaaaaPP.",
      "pppppppppppPPP",
      "paappppppppaaP",
      "paappppppppaaP",
      "pppppAAAAppPPP",
      ".ppppAaaAppPP.",
      "..ppppppppPP..",
    ],
    legs: [["..PPP....PPP..", ".PPP......PPP."], ["...PPP..PPP...", "...PPP..PPP..."]],
  },
  boss: {
    stride: 12,
    colors: {
      v: "#6a33a0", V: "#3d1b5e", L: "#8f5cc4", e: "#ffb36b", w: "#ffffff", m: "#1a0f14",
      g: "#ffd166", G: "#c9962e", r: "#ff5a5a", c: "#2b1240", s: "#c9962e",
    },
    debris: "vVLg",
    body: [
      "....g...gg...g....",
      "....gg..gg..gg....",
      "....gggggggggg....",
      "....gGrGGGGrGg....",
      "...vvvvvvvvvvvV...",
      "..vLLvvvvvvvvvVV..",
      "..vLeevvvvveevVV..",
      "..vvvvvvvvvvvvVV..",
      "..vvvmwmmmmwmvVV..",
      "...vvvvvvvvvvVV...",
      ".csssvvvvvvvvsssc.",
      "ccvvvvvvvvvvvvvVcc",
      "ccvvvvvvvvvvvvvVcc",
      "ccvvvvggggggvvvVcc",
      "c.vvvvvGGvvvvvVV.c",
      "..VvvvvvvvvvvvVV..",
    ],
    legs: [["...VVVV....VVVV...", "..VVVV......VVVV.."], ["....VVVV..VVVV....", "....VVVV..VVVV...."]],
  },
};
const BURN_SPRITE = {
  colors: { o: "#ff7a1a", y: "#ffd166", W: "#fff6d5" },
  frames: [
    ["..o..", ".oo..", ".oyo.", "oyyyo", "oyWyo", ".ooo."],
    ["..o..", "..oo.", ".oyo.", "oyyyo", "oyWyo", ".ooo."],
  ],
};
const CHILL_TINT = [143, 220, 255];

// Towers: a 16-pixel stone base (gold trim at level 3), a head drawn over the barrel, and the barrel
// itself, which is drawn as a line of pixels so it can turn. barrel and thick are in sprite pixels.
const TOWER_ART = {
  arrow: {
    stone: "#4a3b2e", barrel: 8, thick: 2,
    colors: { y: "#f4d35e", o: "#c9962e", W: "#fff6d5" },
    head: [".yyyy.", "yWyyyo", "yyyyyo", "yyyyyo", "yyyyoo", ".oooo."],
  },
  cannon: {
    stone: "#3b302a", barrel: 8, thick: 5,
    colors: { o: "#ee964b", L: "#ffc48a", S: "#b8652a", R: "#ff5a1f" },
    head: ["..oooo..", ".oLooos.", "oLoooooS", "oooooooS", "oooooooS", "ooooooSS", ".ooooSS.", "..oSSS.."],
    topHead: ["..oooo..", ".oLooos.", "oLoooooS", "oooRRooS", "oooRRooS", "ooooooSS", ".ooooSS.", "..oSSS.."],
  },
  frost: {
    stone: "#34404a", barrel: 7, thick: 3,
    colors: { i: "#7ad3ff", W: "#e0f7ff", d: "#3e8fc0" },
    head: ["....i....", "...iWi...", "..iWiii..", ".iWiiiid.", "iiiiiiiid", ".iiiiiid.", "..iiidd..", "...idd...", "....d...."],
  },
};
const TRIM = ["#5a4a3f", "#d9a441"];

// Bricks inside two pixels of trim and outline; light from the top left.
function towerBaseRows() {
  const rows = [];
  for (let y = 0; y < 16; y++) {
    let row = "";
    for (let x = 0; x < 16; x++) {
      const brick = y === 5 || y === 9 || ((y < 5 || y > 9) && x === 7) || (y > 5 && y < 9 && (x === 4 || x === 10));
      if (x === 0 || y === 0 || x === 15 || y === 15) row += "k";
      else if (x === 1 || y === 1 || x === 14 || y === 14) row += "t";
      else if (x === 13 || y === 13) row += "d";
      else if (x === 2 || y === 2) row += "h";
      else row += brick ? "m" : "s";
    }
    rows.push(row);
  }
  return rows;
}

function makeKeep() {
  const n = 27, c = 13;
  const cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const g = cv.getContext("2d");
  const disc = (r, color) => {
    g.fillStyle = color;
    for (let y = -r; y <= r; y++) { const h = Math.floor(Math.sqrt((r + 0.5) ** 2 - y * y)); g.fillRect(c - h, c + y, h * 2 + 1, 1); }
  };
  // Eight battlements on a ring, then the wall and the fire pit.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const bx = Math.round(c + Math.cos(a) * 10) - 2, by = Math.round(c + Math.sin(a) * 10) - 2;
    g.fillStyle = OUTLINE; g.fillRect(bx - 1, by - 1, 6, 6);
    g.fillStyle = "#6f6156"; g.fillRect(bx, by, 4, 4);
    g.fillStyle = "#8c7b6b"; g.fillRect(bx, by, 4, 1);
  }
  disc(10, OUTLINE);
  disc(9, "#8c7b6b");
  g.fillStyle = "#a8988a";
  for (let y = -8; y <= -5; y++) g.fillRect(c - 6 - y, c + y, 3, 1);
  g.fillStyle = "#6f6156";
  for (const [x, y] of [[-7, 2], [-6, 5], [6, -4], [7, 1], [3, 7], [-2, -8], [5, 6]]) g.fillRect(c + x, c + y, 2, 1);
  disc(6, OUTLINE);
  disc(5, "#3a2c22");
  return cv;
}
let KEEP_SPRITE = null;

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(hex, to, f) {
  const c = rgb(hex);
  return `rgb(${c.map((v, i) => Math.round(v + (to[i] - v) * f)).join(",")})`;
}

// recolor maps a palette color to the one drawn; the outline keeps its color.
function makeSprite(rows, colors, outline, recolor) {
  const pad = outline ? 1 : 0;
  const w = rows[0].length, h = rows.length;
  const cv = document.createElement("canvas");
  cv.width = w + pad * 2;
  cv.height = h + pad * 2;
  const g = cv.getContext("2d");
  const filled = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] !== ".";
  for (let y = -pad; y < h + pad; y++) {
    for (let x = -pad; x < w + pad; x++) {
      if (filled(x, y)) g.fillStyle = recolor(colors[rows[y][x]]);
      else if (outline && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))) g.fillStyle = OUTLINE;
      else continue;
      g.fillRect(x + pad, y + pad, 1, 1);
    }
  }
  return cv;
}

// img[variant * 2 + frame]: variant 0 normal, 1 slowed, 2 hit flash.
function buildSprites() {
  const variants = [(c) => c, (c) => mix(c, CHILL_TINT, 0.55), () => "#ffffff"];
  for (const sp of Object.values(SPRITES)) {
    sp.img = [];
    for (const recolor of variants) for (const legs of sp.legs) sp.img.push(makeSprite(sp.body.concat(legs), sp.colors, true, recolor));
    sp.debrisIds = [...sp.debris].map((k) => colorId(sp.colors[k]));
  }
  BURN_SPRITE.img = BURN_SPRITE.frames.map((rows) => makeSprite(rows, BURN_SPRITE.colors, false, (c) => c));
  const baseRows = towerBaseRows();
  for (const art of Object.values(TOWER_ART)) {
    const stone = { k: OUTLINE, s: art.stone, m: mix(art.stone, [20, 14, 10], 0.45), h: mix(art.stone, [255, 240, 220], 0.18), d: mix(art.stone, [10, 8, 6], 0.35) };
    art.base = TRIM.map((t) => makeSprite(baseRows, { ...stone, t }, false, (c) => c));
    art.heads = [art.head, art.topHead || art.head].map((rows) => makeSprite(rows, art.colors, true, (c) => c));
  }
  KEEP_SPRITE = makeKeep();
}

// ---------- particles ----------
// Pixel debris lives in fixed typed arrays, so a screen full of kills allocates nothing per frame.
// When all slots are in use the oldest particle is replaced.
let pX = new Float32Array(MAX_PARTICLES);
let pY = new Float32Array(MAX_PARTICLES);
let pVX = new Float32Array(MAX_PARTICLES);
let pVY = new Float32Array(MAX_PARTICLES);
const pT = new Float32Array(MAX_PARTICLES);
const pLife = new Float32Array(MAX_PARTICLES);
const pSize = new Uint8Array(MAX_PARTICLES);
const pGrav = new Float32Array(MAX_PARTICLES);
const pColor = new Uint8Array(MAX_PARTICLES);
let pNext = 0;
const palette = [];
const paletteIds = new Map();

function colorId(color) {
  let id = paletteIds.get(color);
  if (id === undefined) {
    id = palette.length;
    palette.push(color);
    paletteIds.set(color, id);
  }
  return id;
}

// size is in sprite pixels; grav pulls down the screen (negative floats up).
function particle(x, y, vx, vy, life, size, color, grav = 0) {
  const i = pNext;
  pNext = (pNext + 1) % MAX_PARTICLES;
  pX[i] = x; pY[i] = y; pVX[i] = vx; pVY[i] = vy;
  pT[i] = life; pLife[i] = life; pSize[i] = size; pColor[i] = color; pGrav[i] = grav;
}

function stepParticles(dt) {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (pT[i] <= 0) continue;
    pT[i] -= dt;
    pVY[i] += pGrav[i] * dt;
    pX[i] += pVX[i] * dt;
    pY[i] += pVY[i] * dt;
  }
}

const FX = {
  ember: colorId("#ffb36b"), fire: colorId("#ff7a1a"), gold: colorId("#ffd166"), white: colorId("#fff6d5"),
  smoke: colorId("#5e544c"), ash: colorId("#8a7d70"), ice: colorId("#bdf0ff"), frost: colorId("#7ad3ff"),
};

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
  pT.fill(0);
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

const EMBER_BITS = [FX.ember, FX.fire, FX.gold];
const SCORCH_BITS = [FX.fire, FX.gold, FX.white];
const ICE_BITS = [FX.ice, FX.frost, FX.white];

// Pixel bits thrown up and out from a point, falling back down. colors are palette ids.
function debris(x, y, colors, n, power = 1, grav = 320) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (50 + Math.random() * 100) * power;
    particle(x, y, Math.cos(a) * v, Math.sin(a) * v - 50 * power, 0.35 + Math.random() * 0.35, Math.random() < 0.35 ? 2 : 1, colors[i % colors.length], grav);
  }
}

function smoke(x, y, n) {
  for (let i = 0; i < n; i++) {
    particle(x + (Math.random() - 0.5) * 8, y + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 16, -14 - Math.random() * 14,
      0.45 + Math.random() * 0.3, Math.random() < 0.4 ? 3 : 2, Math.random() < 0.5 ? FX.smoke : FX.ash, 0);
  }
}

// Short bits that carry on in the direction the shot was flying.
function hitSparks(x, y, ux, uy, color, n) {
  for (let i = 0; i < n; i++) {
    const v = 60 + Math.random() * 70;
    particle(x, y, (ux + (Math.random() - 0.5) * 1.4) * v, (uy + (Math.random() - 0.5) * 1.4) * v, 0.12 + Math.random() * 0.12, 1, color, 0);
  }
}

// pierce skips armor: fire (burning and the ember burst) does.
// flash is off for burn ticks, which land every frame and would keep the foe white.
function damage(e, amount, pierce, flash = true) {
  if (e.dead) return;
  e.hp -= pierce ? amount : Math.max(1, amount - e.armor);
  if (flash) e.flash = HIT_FLASH;
  if (e.hp > 0) return;
  e.dead = true;
  kills++;
  gold += e.reward;
  if (!burst && ember < EMBER_FULL) {
    ember = Math.min(EMBER_FULL, ember + EMBER_PER_KILL);
    if (ember >= EMBER_FULL) sfx("ready");
  }
  floatText(`+${e.reward}`, e.x, e.y - 12, "#ffd166");
  const sp = SPRITES[e.type];
  effects.push({ kind: "pop", x: e.x, y: e.y, r: sp.img[0].width >> 1, t: POP_TIME });
  if (e.type === "boss") {
    debris(e.x, e.y, sp.debrisIds, 36, 1.6);
    debris(e.x, e.y, EMBER_BITS, 16, 1.3);
    smoke(e.x, e.y, 6);
    effects.push({ kind: "boom", x: e.x, y: e.y, r: 70, t: 0.5, life: 0.5 });
    shake = Math.max(shake, 0.5);
    sfx("boss");
  } else {
    debris(e.x, e.y, sp.debrisIds, 10);
    smoke(e.x, e.y, 2);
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
      damage(e, e.burnDps * dt, true, false);
      if (Math.random() < dt * 8) particle(e.x + (Math.random() - 0.5) * 8, e.y - e.r - 4, (Math.random() - 0.5) * 20, -40, 0.35, 1, FX.ember);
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
    const ux = Math.cos(t.angle), uy = Math.sin(t.angle);
    for (const aim of top && t.type === "arrow" && second ? [target, second] : [target]) {
      shots.push({
        x: t.x + ux * 14, y: t.y + uy * 14, ux, uy, trav: 0,
        target: aim, tx: aim.x, ty: aim.y, speed: TOWERS[t.type].speed,
        dmg: s.dmg, splash: s.splash, slow: s.slow, slowTime: s.slowTime, type: t.type, top,
      });
    }
    if (t.type === "cannon") smoke(t.x + ux * 18, t.y + uy * 18, 2);
    sfx(t.type, t.type === "cannon" ? 0.08 : 0.05);
  }

  for (const sh of shots) {
    if (!sh.target.dead) { sh.tx = sh.target.x; sh.ty = sh.target.y; }
    const dx = sh.tx - sh.x, dy = sh.ty - sh.y;
    const dist = Math.hypot(dx, dy);
    const stepLen = sh.speed * dt;
    if (dist > stepLen) {
      sh.ux = dx / dist;
      sh.uy = dy / dist;
      sh.x += sh.ux * stepLen;
      sh.y += sh.uy * stepLen;
      sh.trav += stepLen;
      continue;
    }
    sh.done = true;
    if (sh.splash) {
      for (const e of enemies) {
        if (e.dead || Math.hypot(e.x - sh.tx, e.y - sh.ty) > sh.splash) continue;
        damage(e, sh.dmg);
        if (sh.top && !e.dead) ignite(e, sh.dmg * 0.25);
      }
      effects.push({ kind: "boom", x: sh.tx, y: sh.ty, r: sh.splash, t: 0.35, life: 0.35, top: sh.top });
      debris(sh.tx, sh.ty, sh.top ? SCORCH_BITS : EMBER_BITS, 8, 0.8, 200);
      smoke(sh.tx, sh.ty, 3);
    } else if (!sh.target.dead) {
      hitSparks(sh.target.x, sh.target.y, sh.ux, sh.uy, sh.slow ? FX.ice : FX.white, 3);
      damage(sh.target, sh.dmg);
      if (sh.slow) {
        for (const e of enemies) {
          if (e === sh.target || (sh.top && !e.dead && Math.hypot(e.x - sh.tx, e.y - sh.ty) <= CHILL_AREA)) chill(e, sh.slow, sh.slowTime);
        }
        if (sh.top) {
          effects.push({ kind: "frost", x: sh.tx, y: sh.ty, r: CHILL_AREA, t: 0.3 });
          debris(sh.tx, sh.ty, ICE_BITS, 6, 0.6, 120);
        }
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
  stepParticles(dt);
  for (const fx of effects) {
    fx.t -= dt;
    if (fx.kind === "text") fx.y -= 30 * dt;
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
  for (const s of shots) { swap(s, "x", "y"); swap(s, "tx", "ty"); swap(s, "ux", "uy"); }
  for (const fx of effects) swap(fx, "x", "y");
  [pX, pY, pVX, pVY] = [pY, pX, pVY, pVX];
  if (hover) swap(hover, "c", "r");
}

// The canvas covers the whole stage. The map sits in its middle and the space around it is
// drawn as more grass, so there are no empty bars whatever shape the window has.
// scale is device pixels per map unit; px is map units per sprite pixel, a whole number of device pixels.
const view = { tile: T, offX: 0, offY: 0, dpr: 1, scale: 1, px: SPRITE_PX, top: 0, bottom: 0 }; // tile and offsets in CSS pixels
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
  view.scale = (view.tile / T) * view.dpr;
  view.px = Math.max(1, Math.round(SPRITE_PX * view.scale)) / view.scale;
  // The rows of the stage in map units, with a tile to spare for the shake.
  view.top = (-view.offY * T) / view.tile - T;
  view.bottom = ((box.height - view.offY) * T) / view.tile + T;
  canvas.width = Math.round(box.width * view.dpr);
  canvas.height = Math.round(box.height * view.dpr);
  paintMap();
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
// Everything on the battlefield is drawn in sprite pixels: view.px map units, which is a whole number
// of device pixels, so the ground, towers, foes and effects share one grid and stay square as they move.
const snap = (v) => Math.round(v * view.scale) / view.scale;

// A square of size sprite pixels centred on x, y.
function pixel(x, y, size) {
  const s = size * view.px;
  ctx.fillRect(snap(x - s / 2), snap(y - s / 2), s, s);
}

// A filled disc, or a ring thick pixels wide, built from rows of sprite pixels; r is in sprite pixels.
function pixelDisc(x, y, r, thick = 0) {
  const u = view.px, x0 = snap(x), y0 = snap(y), inR = r - thick;
  for (let dy = -r; dy <= r; dy++) {
    const yy = y0 + dy * u;
    if (yy < view.top || yy > view.bottom) continue;
    const half = Math.floor(Math.sqrt((r + 0.5) ** 2 - dy * dy));
    const inner = thick && Math.abs(dy) < inR + 0.5 ? Math.floor(Math.sqrt((inR + 0.5) ** 2 - dy * dy)) : -1;
    if (inner < 0) { ctx.fillRect(x0 - half * u, yy, (half * 2 + 1) * u, u); continue; }
    const span = Math.max(1, half - inner);
    ctx.fillRect(x0 - half * u, yy, span * u, u);
    ctx.fillRect(x0 + (half - span + 1) * u, yy, span * u, u);
  }
}

// A one-pixel frame just inside the box.
function pixelFrame(x, y, w, h) {
  const u = view.px, x0 = snap(x), y0 = snap(y), x1 = snap(x + w), y1 = snap(y + h);
  ctx.fillRect(x0, y0, x1 - x0, u);
  ctx.fillRect(x0, y1 - u, x1 - x0, u);
  ctx.fillRect(x0, y0, u, y1 - y0);
  ctx.fillRect(x1 - u, y0, u, y1 - y0);
}

function drawSprite(img, x, y) {
  const u = view.px, w = img.width * u, h = img.height * u;
  ctx.drawImage(img, snap(x - w / 2), snap(y - h / 2), w, h);
}

// ---------- ground ----------
// The ground and the road do not move, so they are painted into mapCache when the layout or the
// size changes, and each frame copies it in one call.
const mapCache = document.createElement("canvas");
const GROUND = {
  in: ["#344425", "#2f3d22"], out: ["#27331d", "#232e1a"],
  speck: ["#293620", "#1e2817"], tuft: ["#3d5129", "#2f3d22"], tip: ["#4a6332", "#36452a"],
  petal: "#e8d9b0", bud: "#d9a441",
};
const ROAD = { dirt: "#6b5236", edge: "#4f3d28", rim: "#3e3020", pebble: "#7a5f40", dark: "#5c4630", dash: "#a8865a" };

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Off the map, the road carries on along its first stretch to the edge of the stage.
function isRoad(c, r) {
  if (inMap(c, r)) return pathCells.has(r * COLS + c);
  if (entry.dc) return r === entry.r && (c - entry.c) * entry.dc >= 0;
  return c === entry.c && (r - entry.r) * entry.dr >= 0;
}

function paintMap() {
  mapCache.width = canvas.width;
  mapCache.height = canvas.height;
  const g = mapCache.getContext("2d");
  g.setTransform(view.scale, 0, 0, view.scale, view.offX * view.dpr, view.offY * view.dpr);
  const u = view.px, n = Math.floor(T / u);
  const padC = Math.ceil(view.offX / view.tile) + 1, padR = Math.ceil(view.offY / view.tile) + 1;
  for (let r = -padR; r < ROWS + padR; r++) {
    for (let c = -padC; c < COLS + padC; c++) {
      const x0 = snap(c * T), y0 = snap(r * T);
      // Details are placed in the wide layout's coordinates, so turning the map mirrors them exactly.
      const wc = tall ? r : c, wr = tall ? c : r;
      const rand = rng(wc * 7919 + wr * 104729 + 17);
      const dot = (kx, ky, color) => {
        g.fillStyle = color;
        g.fillRect(x0 + (tall ? ky : kx) * u, y0 + (tall ? kx : ky) * u, u, u);
      };
      const spot = (lo, hi) => lo + Math.floor(rand() * (hi - lo));
      if (isRoad(c, r)) {
        paintRoad(g, c, r, x0, y0, snap((c + 1) * T) - x0, snap((r + 1) * T) - y0, u);
        for (let i = 0; i < 4; i++) dot(spot(3, n - 3), spot(3, n - 3), i < 2 ? ROAD.pebble : ROAD.dark);
        continue;
      }
      const side = inMap(c, r) ? 0 : 1;
      const colors = side ? GROUND.out : GROUND.in;
      g.fillStyle = colors[Math.abs(r + c) % 2];
      g.fillRect(x0, y0, snap((c + 1) * T) - x0, snap((r + 1) * T) - y0);
      for (let i = 0; i < 6; i++) dot(spot(0, n), spot(0, n), GROUND.speck[side]);
      const tufts = rand() < 0.5 ? 1 + (rand() < 0.35 ? 1 : 0) : 0;
      for (let i = 0; i < tufts; i++) {
        const kx = spot(1, n - 4), ky = spot(2, n - 2);
        dot(kx, ky - 1, GROUND.tip[side]); dot(kx, ky, GROUND.tuft[side]); dot(kx + 1, ky + 1, GROUND.tuft[side]);
        dot(kx + 2, ky, GROUND.tuft[side]); dot(kx + 2, ky - 1, GROUND.tip[side]);
      }
      if (!side && rand() < 0.08) {
        const kx = spot(2, n - 3), ky = spot(2, n - 3);
        dot(kx - 1, ky, GROUND.petal); dot(kx + 1, ky, GROUND.petal); dot(kx, ky - 1, GROUND.petal); dot(kx, ky + 1, GROUND.petal);
        dot(kx, ky, GROUND.bud);
      }
    }
  }
}

// Dirt with a two-pixel bank on every side that meets grass, and on inside corners.
function paintRoad(g, c, r, x, y, w, h, u) {
  g.fillStyle = ROAD.dirt;
  g.fillRect(x, y, w, h);
  const up = isRoad(c, r - 1), down = isRoad(c, r + 1), left = isRoad(c - 1, r), right = isRoad(c + 1, r);
  const bank = (bx, by, bw, bh, outer) => { g.fillStyle = outer ? ROAD.rim : ROAD.edge; g.fillRect(bx, by, bw, bh); };
  if (!up) { bank(x, y, w, u, true); bank(x, y + u, w, u, false); }
  if (!down) { bank(x, y + h - u, w, u, true); bank(x, y + h - 2 * u, w, u, false); }
  if (!left) { bank(x, y, u, h, true); bank(x + u, y, u, h, false); }
  if (!right) { bank(x + w - u, y, u, h, true); bank(x + w - 2 * u, y, u, h, false); }
  if (up && left && !isRoad(c - 1, r - 1)) bank(x, y, 2 * u, 2 * u, true);
  if (up && right && !isRoad(c + 1, r - 1)) bank(x + w - 2 * u, y, 2 * u, 2 * u, true);
  if (down && left && !isRoad(c - 1, r + 1)) bank(x, y + h - 2 * u, 2 * u, 2 * u, true);
  if (down && right && !isRoad(c + 1, r + 1)) bank(x + w - 2 * u, y + h - 2 * u, 2 * u, 2 * u, true);
}

// The dashes drift toward the keep to show which way the foes walk.
const DASH_GAP = 16;
function drawDashes() {
  const u = view.px, a = pathPts[0], b = pathPts[1];
  const ax = Math.sign(b.x - a.x), ay = Math.sign(b.y - a.y);
  const far = (Math.max(view.offX, view.offY) / view.tile + 1) * T;
  ctx.fillStyle = ROAD.dash;
  for (let d = (clock * 18) % DASH_GAP - Math.ceil(far / DASH_GAP) * DASH_GAP; d < goal - T / 2; d += DASH_GAP) {
    let x = a.x + ax * d, y = a.y + ay * d, dx = ax, dy = ay;
    if (d > 0) {
      let k = 0, rest = d;
      while (k < segLen.length - 1 && rest > segLen[k]) { rest -= segLen[k]; k++; }
      const p = pathPts[k], q = pathPts[k + 1];
      dx = Math.sign(q.x - p.x); dy = Math.sign(q.y - p.y);
      x = p.x + dx * rest; y = p.y + dy * rest;
    }
    pixel(x, y, 1);
    pixel(x + dx * u, y + dy * u, 1);
  }
}

// ---------- the keep ----------
function drawFlame(x, y, h, w) {
  const u = view.px, x0 = snap(x), y0 = snap(y);
  for (let j = 0; j < h; j++) {
    const f = j / h;
    const half = Math.round(w * Math.sqrt(1 - f) * Math.min(1, 0.55 + f * 2.2));
    const xc = x0 + Math.round(Math.sin(clock * 9 + j * 0.8) * f * 1.5) * u, yy = y0 - (j + 1) * u;
    ctx.fillStyle = "#ff7a1a";
    ctx.fillRect(xc - half * u, yy, (half * 2 + 1) * u, u);
    if (f < 0.75 && half > 1) {
      const m = Math.round(half * 0.55);
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(xc - m * u, yy, (m * 2 + 1) * u, u);
    }
    if (f < 0.4 && half > 2) {
      const m = Math.round(half * 0.2);
      ctx.fillStyle = "#fff6d5";
      ctx.fillRect(xc - m * u, yy, (m * 2 + 1) * u, u);
    }
  }
}

function drawKeep() {
  const { x, y } = keep;
  const life = lives / START_LIVES;
  const flick = Math.sin(clock * 11) * 0.08 + Math.sin(clock * 17.3) * 0.05;
  // Glow on the ground in three steps: the flame is the life bar.
  const glowR = (26 + 50 * life) / view.px;
  ctx.fillStyle = `rgba(255,150,60,${0.03 + 0.05 * life})`;
  for (let i = 3; i >= 1; i--) pixelDisc(x, y, Math.round((glowR * i) / 3));
  drawSprite(KEEP_SPRITE, x, y);
  if (lives > 0) drawFlame(x, y + 3, Math.round(((12 + 22 * life) * (1 + flick)) / view.px), Math.round((5 + 4 * life) / view.px));
}

// ---------- towers ----------
function drawRange(x, y, range, ok, alpha = 1) {
  const r = Math.round(range / view.px);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = ok ? "rgba(255,255,255,0.08)" : "rgba(255,60,60,0.12)";
  pixelDisc(x, y, r);
  ctx.fillStyle = ok ? "rgba(255,255,255,0.4)" : "rgba(255,60,60,0.55)";
  pixelDisc(x, y, r, 1);
  ctx.globalAlpha = 1;
}

function drawTower(t, ghost) {
  const art = TOWER_ART[t.type], top = t.level === MAX_LEVEL, u = view.px;
  if (ghost) ctx.globalAlpha = 0.55;
  drawSprite(art.base[top ? 1 : 0], t.x, t.y);
  if (t === selected) { ctx.fillStyle = "#fff"; pixelFrame(t.x - 8 * u, t.y - 8 * u, 16 * u, 16 * u); }
  // The barrel is a line of pixels, so it can point anywhere and still sit on the grid.
  const ux = Math.cos(t.angle), uy = Math.sin(t.angle), back = (t.kick || 0) * 1.5 * u;
  ctx.fillStyle = "#1f1915";
  for (let k = 0; k <= art.barrel; k++) pixel(t.x + ux * (k * u - back), t.y + uy * (k * u - back), art.thick);
  if (top && t.type === "arrow") {
    for (const side of [-2.5, 2.5]) {
      for (let k = 1; k <= art.barrel - 2; k++) pixel(t.x + ux * (k * u - back) - uy * side * u, t.y + uy * (k * u - back) + ux * side * u, 1);
    }
  }
  drawSprite(art.heads[top ? 1 : 0], t.x, t.y);
  ctx.fillStyle = top ? "#ffd166" : "#fff";
  for (let i = 0; i < t.level; i++) pixel(t.x + (i - 1) * 4 * u, t.y + 6 * u, 2);
  ctx.globalAlpha = 1;
}

// A pixel star at the barrel's end for a moment after each shot.
function drawMuzzle(t) {
  if (t.kick < 0.5) return;
  const art = TOWER_ART[t.type], u = view.px;
  const x = t.x + Math.cos(t.angle) * (art.barrel + 2) * u, y = t.y + Math.sin(t.angle) * (art.barrel + 2) * u;
  const big = t.type === "cannon" ? 2 : 1;
  ctx.fillStyle = TOWERS[t.type].color;
  pixel(x, y, big * 2 + 1);
  ctx.fillStyle = "#fff6d5";
  pixel(x, y, big + 1);
  if (t.kick > 0.8) {
    ctx.fillStyle = TOWERS[t.type].color;
    for (let k = 1; k <= big + 1; k++) {
      const d = (big + k) * u;
      pixel(x + d, y, 1); pixel(x - d, y, 1); pixel(x, y + d, 1); pixel(x, y - d, 1);
    }
  }
}

// ---------- foes, shots and effects ----------
function drawEnemy(e) {
  const sp = SPRITES[e.type];
  // The walk frame follows distance walked, so slowed foes also step slower.
  const step = Math.floor(e.d / sp.stride) & 1;
  const img = sp.img[(e.flash > 0 ? 4 : e.slowT > 0 ? 2 : 0) + step];
  const u = view.px, w = img.width * u, h = img.height * u;
  const x = snap(e.x - w / 2), y = snap(e.y - h / 2);
  ctx.globalAlpha = Math.min(1, e.d / 30 + 0.15); // fade in at the far end of the road
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(snap(e.x - w * 0.35), y + h - u, snap(w * 0.7), u * 2);
  ctx.drawImage(img, x, y, w, h);
  if (e.burnT > 0) {
    const fl = BURN_SPRITE.img[Math.floor(clock * 10) & 1];
    ctx.drawImage(fl, snap(e.x - (fl.width * u) / 2), y - (fl.height - 2) * u, fl.width * u, fl.height * u);
  }
  if (e.hp < e.maxHp) {
    const top = y - u * (e.burnT > 0 ? 7 : 4);
    ctx.fillStyle = "#300";
    ctx.fillRect(x, top, w, u * 2);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? "#7bd88f" : "#ff6b6b";
    ctx.fillRect(x, top, snap(w * Math.max(0, e.hp / e.maxHp)), u * 2);
  }
  ctx.globalAlpha = 1;
}

// Each shot is a few pixels with a trail behind it, cut short until it has flown that far.
function drawShot(s) {
  const gap = view.px * (s.type === "arrow" ? 1 : 2);
  const n = Math.min(s.type === "arrow" ? 4 : 3, Math.floor(s.trav / gap));
  for (let i = n; i >= 1; i--) {
    const x = s.x - s.ux * gap * i, y = s.y - s.uy * gap * i;
    ctx.globalAlpha = 1 - i / (n + 1.5);
    if (s.type === "arrow") { ctx.fillStyle = i === n ? "#c9962e" : "#f4d35e"; pixel(x, y, 1); }
    else if (s.type === "frost") { ctx.fillStyle = i & 1 ? "#7ad3ff" : "#fff6d5"; pixel(x, y, 1); }
    else { ctx.fillStyle = s.top ? (i === 1 ? "#ffd166" : "#ff7a1a") : "#8a7d70"; pixel(x, y, i === 1 ? 2 : 1); }
  }
  ctx.globalAlpha = 1;
  if (s.type === "arrow") { ctx.fillStyle = "#fff6d5"; pixel(s.x, s.y, 1); }
  else if (s.type === "frost") { ctx.fillStyle = "#bdf0ff"; pixel(s.x, s.y, 2); ctx.fillStyle = "#fff"; pixel(s.x, s.y, 1); }
  else {
    ctx.fillStyle = OUTLINE; pixel(s.x, s.y, 4);
    ctx.fillStyle = s.top ? "#ff5a1f" : "#3b302a"; pixel(s.x, s.y, 2);
  }
}

function drawBurst() {
  if (!burst) return;
  const fade = Math.max(0, 1 - burst.r / Math.hypot(W, H)), r = Math.round(burst.r / view.px);
  ctx.fillStyle = `rgba(255,120,30,${0.55 * fade + 0.15})`;
  pixelDisc(keep.x, keep.y, r + 6, 13);
  ctx.fillStyle = `rgba(255,225,140,${0.7 * fade + 0.2})`;
  pixelDisc(keep.x, keep.y, r + 2, 4);
}

function drawParticles() {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (pT[i] <= 0) continue;
    ctx.globalAlpha = Math.min(1, (pT[i] / pLife[i]) * 2.5);
    ctx.fillStyle = palette[pColor[i]];
    pixel(pX[i], pY[i], pSize[i]);
  }
  ctx.globalAlpha = 1;
}

// The pixel font has 9 font pixels to the em. Text is sized to whole sprite pixels so it stays sharp,
// and outlined by drawing it four times one pixel off.
function drawText(fx) {
  const u = view.px;
  const scale = Math.max(Math.round(fx.size / (9 * u)), Math.ceil((MIN_TEXT_PX * T) / view.tile / (9 * u)), 1);
  const fp = u * scale;
  ctx.font = `${fp * 9}px "Ember Pixel", system-ui, sans-serif`;
  const w = ctx.measureText(fx.text).width;
  // Keep long lines inside the map, whichever way it is turned.
  const x = snap(Math.max(fp, Math.min(W - w - fp, fx.x - w / 2))), y = snap(fx.y);
  ctx.fillStyle = OUTLINE;
  ctx.fillText(fx.text, x - fp, y);
  ctx.fillText(fx.text, x + fp, y);
  ctx.fillText(fx.text, x, y - fp);
  ctx.fillText(fx.text, x, y + fp);
  ctx.fillStyle = fx.color;
  ctx.fillText(fx.text, x, y);
}

// Text goes in a second pass, above the particles.
function drawEffects(textPass) {
  ctx.textAlign = "left";
  for (const fx of effects) {
    if ((fx.kind === "text") !== textPass) continue;
    if (fx.kind === "boom") {
      // A bright core for the first moment, then a ring that rolls out to the blast's reach and fades.
      const f = 1 - fx.t / fx.life, full = fx.r / view.px, r = Math.round(full * (0.4 + 0.6 * Math.sqrt(f)));
      const ring = fx.top ? "#ff5a1f" : "#ff8c28";
      ctx.globalAlpha = Math.min(1, (fx.t / fx.life) * 2.5);
      if (f < 0.25) {
        ctx.fillStyle = ring;
        pixelDisc(fx.x, fx.y, Math.round(full * 0.4));
        ctx.fillStyle = "#fff6d5";
        pixelDisc(fx.x, fx.y, Math.round(full * 0.22));
      } else {
        ctx.fillStyle = "rgba(255,140,40,0.18)";
        pixelDisc(fx.x, fx.y, r);
        ctx.fillStyle = ring;
        pixelDisc(fx.x, fx.y, r, 1);
        ctx.fillStyle = "#ffd166";
        pixelDisc(fx.x, fx.y, r - 1, 1);
      }
    } else if (fx.kind === "frost") {
      const r = Math.round((fx.r / view.px) * (1 - (fx.t / 0.3) * 0.4));
      ctx.globalAlpha = Math.min(1, fx.t * 4);
      ctx.fillStyle = "rgba(122,211,255,0.35)";
      pixelDisc(fx.x, fx.y, r);
      ctx.fillStyle = "#bdf0ff";
      pixelDisc(fx.x, fx.y, r, 1);
    } else if (fx.kind === "pop") {
      // A white flash the size of the foe that opens into a ring.
      const f = 1 - fx.t / POP_TIME;
      ctx.fillStyle = f < 0.35 ? "#ffffff" : "#ffe9b0";
      ctx.globalAlpha = Math.min(1, fx.t * 8);
      pixelDisc(fx.x, fx.y, Math.round(fx.r * (0.5 + f * 0.9)), f < 0.35 ? 0 : 1);
    } else if (fx.kind === "range") {
      drawRange(fx.x, fx.y, fx.r, true, Math.min(1, fx.t * 2));
    } else if (fx.kind === "ring") {
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      pixelDisc(fx.x, fx.y, Math.round((34 * Math.max(0, 1 - fx.t * 2)) / view.px), 2);
    } else {
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      drawText(fx);
    }
    ctx.globalAlpha = 1;
  }
}

function draw() {
  // Shake moves the whole picture by whole sprite pixels.
  let sx = 0, sy = 0;
  if (shake > 0) { sx = snap((Math.random() - 0.5) * shake * 22); sy = snap((Math.random() - 0.5) * shake * 22); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = GROUND.out[1];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(mapCache, Math.round(sx * view.scale), Math.round(sy * view.scale));
  ctx.setTransform(view.scale, 0, 0, view.scale, view.offX * view.dpr + Math.round(sx * view.scale), view.offY * view.dpr + Math.round(sy * view.scale));
  ctx.imageSmoothingEnabled = false; // resizing the canvas turns it back on
  drawDashes();
  if (selected) drawRange(selected.x, selected.y, towerStats(selected).range, true);
  for (const t of towers) drawTower(t, false);
  for (const t of towers) drawMuzzle(t);
  if (hover && inMap(hover.c, hover.r) && (phase === "build" || phase === "wave")) {
    const x = hover.c * T + T / 2, y = hover.r * T + T / 2;
    if (buildType) {
      const ok = canBuild(hover.c, hover.r) && gold >= TOWERS[buildType].cost;
      drawRange(x, y, TOWERS[buildType].range, ok);
      drawTower({ type: buildType, x, y, level: 1, angle: -Math.PI / 2 }, true);
    }
    if (hover.kbd) {
      ctx.fillStyle = "#fff";
      pixelFrame(x - T / 2 + 2, y - T / 2 + 2, T - 4, T - 4);
    }
  }
  drawKeep();
  for (const e of enemies) drawEnemy(e);
  for (const s of shots) drawShot(s);
  drawBurst();
  drawEffects(false);
  drawParticles();
  drawEffects(true);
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
    particle(keep.x + (Math.random() - 0.5) * 10, keep.y - 12, (Math.random() - 0.5) * 14, -26 - Math.random() * 20, 0.9, 1, FX.ember);
  }
  updateUi();
  draw();
  requestAnimationFrame(frame);
}

buildSprites();
reset();
fit();
showOverlay("title", false);
requestAnimationFrame(frame);
