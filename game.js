"use strict";

const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const COLS = 16;
const ROWS = 11;
const T = 40;
const W = COLS * T;
const H = ROWS * T;
const MAX_WAVE = 20;
const MAX_LEVEL = 3;
const BEST_KEY = "ember-keep.best";
const $ = (id) => document.getElementById(id);

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
fitCanvas();
addEventListener("resize", fitCanvas);

// ---------- map ----------
// Path corners in tile coordinates; the first and last points sit just off the map.
const WAYPOINTS = [[-1, 2], [3, 2], [3, 8], [8, 8], [8, 2], [12, 2], [12, 7], [16, 7]];
const pathCells = new Set();
for (let k = 0; k < WAYPOINTS.length - 1; k++) {
  let [c, r] = WAYPOINTS[k];
  const [c1, r1] = WAYPOINTS[k + 1];
  const dc = Math.sign(c1 - c), dr = Math.sign(r1 - r);
  for (;;) {
    if (c >= 0 && c < COLS) pathCells.add(r * COLS + c);
    if (c === c1 && r === r1) break;
    c += dc;
    r += dr;
  }
}
const pathPts = WAYPOINTS.map(([c, r]) => ({ x: c * T + T / 2, y: r * T + T / 2 }));
const segLen = pathPts.slice(1).map((p, k) => Math.hypot(p.x - pathPts[k].x, p.y - pathPts[k].y));
const pathLength = segLen.reduce((a, b) => a + b, 0);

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
  arrow: { name: "궁수탑", cost: 50, range: 110, rate: 0.5, dmg: 14, speed: 480, color: "#f4d35e" },
  cannon: { name: "대포탑", cost: 100, range: 100, rate: 1.4, dmg: 36, speed: 300, splash: 55, color: "#ee964b" },
  frost: { name: "서리탑", cost: 75, range: 90, rate: 0.8, dmg: 6, speed: 380, slow: 0.45, slowTime: 1.6, color: "#7ad3ff" },
};
const TOWER_KEYS = ["arrow", "cannon", "frost"];

const ENEMIES = {
  grunt: { name: "졸개", hp: 40, speed: 48, reward: 6, color: "#d1495b", r: 10, dmg: 1 },
  runner: { name: "질주병", hp: 24, speed: 92, reward: 5, color: "#edae49", r: 8, dmg: 1 },
  tank: { name: "중갑병", hp: 170, speed: 30, reward: 15, color: "#8d6a9f", r: 14, dmg: 2 },
  boss: { name: "보스", hp: 700, speed: 26, reward: 100, color: "#5b2a86", r: 18, dmg: 10 },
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
const sellValue = (t) => Math.floor(t.spent * 0.7);

function buildWave(n) {
  const list = [];
  for (let i = 0; i < 6 + n * 2; i++) {
    const r = (i * 7 + n * 3) % 10;
    let type = "grunt";
    if (n >= 3 && r < 3) type = "runner";
    if (n >= 5 && r >= 8) type = "tank";
    list.push(type);
  }
  if (n % 10 === 0) list.push("boss");
  return list;
}
const hpScale = (n) => 1 + 0.25 * (n - 1) + 0.025 * (n - 1) ** 2;

// ---------- state ----------
let phase, gold, lives, wave, towers, enemies, shots, effects, queue, spawnT;
let buildType = null;
let selected = null;
let hover = null;
let speed = 1;
let best = 0;
try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { /* ignore */ }

function reset() {
  phase = "build"; // build | wave | won | lost
  gold = 150;
  lives = 20;
  wave = 0;
  towers = [];
  enemies = [];
  shots = [];
  effects = [];
  queue = [];
  spawnT = 0;
  buildType = null;
  selected = null;
  renderInfo();
}

function startWave() {
  if (phase === "won" || phase === "lost") { reset(); return; }
  if (phase !== "build") return;
  wave++;
  queue = buildWave(wave);
  spawnT = 0;
  phase = "wave";
  renderInfo();
}

function towerAt(c, r) { return towers.find((t) => t.c === c && t.r === r); }
function canBuild(c, r) { return c >= 0 && r >= 0 && c < COLS && r < ROWS && !pathCells.has(r * COLS + c) && !towerAt(c, r); }

function place(c, r) {
  const cost = TOWERS[buildType].cost;
  if (!canBuild(c, r) || gold < cost) return false;
  gold -= cost;
  towers.push({ type: buildType, c, r, x: c * T + T / 2, y: r * T + T / 2, level: 1, spent: cost, cd: 0, angle: -Math.PI / 2 });
  return true;
}

function upgrade() {
  if (!selected || selected.level >= MAX_LEVEL) return;
  const cost = upgradeCost(selected);
  if (gold < cost) return;
  gold -= cost;
  selected.spent += cost;
  selected.level++;
  effects.push({ kind: "ring", x: selected.x, y: selected.y, t: 0.5, color: TOWERS[selected.type].color });
  renderInfo();
}

function sell() {
  if (!selected) return;
  gold += sellValue(selected);
  floatText(`+${sellValue(selected)}`, selected.x, selected.y, "#ffd166");
  towers = towers.filter((t) => t !== selected);
  selected = null;
  renderInfo();
}

// ---------- simulation ----------
function floatText(text, x, y, color) { effects.push({ kind: "text", text, x, y, color, t: 0.8 }); }

function damage(e, amount) {
  if (e.dead) return;
  e.hp -= amount;
  if (e.hp <= 0) {
    e.dead = true;
    gold += e.reward;
    floatText(`+${e.reward}`, e.x, e.y - 12, "#ffd166");
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 90;
      effects.push({ kind: "spark", x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.5, color: e.color });
    }
  }
}

function spawnEnemy(type) {
  const def = ENEMIES[type];
  const hp = Math.round(def.hp * hpScale(wave));
  const p = pointAt(0);
  enemies.push({ type, ...def, hp, maxHp: hp, d: 0, x: p.x, y: p.y, slowT: 0, slowAmt: 0, dead: false });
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
    e.slowT = Math.max(0, e.slowT - dt);
    e.d += e.speed * (e.slowT > 0 ? 1 - e.slowAmt : 1) * dt;
    if (e.d >= pathLength) {
      e.dead = true;
      e.leaked = true;
      lives = Math.max(0, lives - e.dmg);
      effects.push({ kind: "ring", x: W - T / 2, y: pathPts[pathPts.length - 2].y, t: 0.4, color: "#ff4d4d" });
      continue;
    }
    const p = pointAt(e.d);
    e.x = p.x;
    e.y = p.y;
  }

  for (const t of towers) {
    const s = towerStats(t);
    t.cd -= dt;
    // Target the enemy furthest along the path — it is the one about to leak.
    let target = null;
    for (const e of enemies) {
      if (e.dead || Math.hypot(e.x - t.x, e.y - t.y) > s.range) continue;
      if (!target || e.d > target.d) target = e;
    }
    if (!target) continue;
    t.angle = Math.atan2(target.y - t.y, target.x - t.x);
    if (t.cd > 0) continue;
    t.cd = s.rate;
    shots.push({
      x: t.x + Math.cos(t.angle) * 14, y: t.y + Math.sin(t.angle) * 14,
      target, tx: target.x, ty: target.y, speed: TOWERS[t.type].speed,
      dmg: s.dmg, splash: s.splash, slow: s.slow, slowTime: s.slowTime, type: t.type,
    });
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
      for (const e of enemies) if (Math.hypot(e.x - sh.tx, e.y - sh.ty) <= sh.splash) damage(e, sh.dmg);
      effects.push({ kind: "boom", x: sh.tx, y: sh.ty, r: sh.splash, t: 0.35 });
    } else if (!sh.target.dead) {
      damage(sh.target, sh.dmg);
      if (sh.slow) {
        sh.target.slowAmt = sh.target.slowT > 0 ? Math.max(sh.target.slowAmt, sh.slow) : sh.slow;
        sh.target.slowT = sh.slowTime;
      }
    }
  }

  enemies = enemies.filter((e) => !e.dead);
  shots = shots.filter((s) => !s.done);

  for (const fx of effects) {
    fx.t -= dt;
    if (fx.kind === "text") fx.y -= 30 * dt;
    if (fx.kind === "spark") { fx.x += fx.vx * dt; fx.y += fx.vy * dt; }
  }
  effects = effects.filter((fx) => fx.t > 0);

  if (lives <= 0 && phase !== "lost") {
    phase = "lost";
    saveBest();
    renderInfo();
  } else if (phase === "wave" && !queue.length && !enemies.length) {
    const bonus = 10 + wave * 2;
    gold += bonus;
    floatText(`웨이브 보너스 +${bonus}`, W / 2, H / 2, "#ffd166");
    phase = wave >= MAX_WAVE ? "won" : "build";
    if (phase === "won") saveBest();
    renderInfo();
  }
}

function saveBest() {
  const reached = phase === "won" ? MAX_WAVE : wave - 1;
  if (reached > best) {
    best = reached;
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* ignore */ }
  }
}

// ---------- input ----------
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    c: Math.floor(((e.clientX - rect.left) / rect.width) * COLS),
    r: Math.floor(((e.clientY - rect.top) / rect.height) * ROWS),
  };
}

canvas.addEventListener("pointermove", (e) => { hover = cellFromEvent(e); });
canvas.addEventListener("pointerleave", () => { hover = null; });
canvas.addEventListener("pointerdown", (e) => {
  if (phase === "won" || phase === "lost") { reset(); return; }
  const { c, r } = cellFromEvent(e);
  hover = { c, r };
  const t = towerAt(c, r);
  if (t) { selected = t; buildType = null; }
  else if (buildType) {
    // Keep the build tool active so several towers can be placed in a row.
    if (!place(c, r)) selected = null;
  } else selected = null;
  renderInfo();
});

function chooseBuild(type) {
  buildType = buildType === type ? null : type;
  selected = null;
  renderInfo();
}

document.querySelectorAll(".tower").forEach((btn) => btn.addEventListener("click", () => chooseBuild(btn.dataset.type)));
$("wave-btn").addEventListener("click", startWave);
$("speed-btn").addEventListener("click", toggleSpeed);
$("info").addEventListener("click", (e) => {
  if (e.target.id === "upg") upgrade();
  else if (e.target.id === "sell") sell();
});

// Drop focus after a click so Space/Enter go to the game instead of re-pressing the button.
document.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) b.blur(); });

function toggleSpeed() { speed = speed === 3 ? 1 : speed + 1; }

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k >= "1" && k <= "3") chooseBuild(TOWER_KEYS[Number(k) - 1]);
  else if (k === " ") { e.preventDefault(); startWave(); }
  else if (k === "escape") { buildType = null; selected = null; renderInfo(); }
  else if (k === "u") upgrade();
  else if (k === "s") sell();
  else if (k === "f") toggleSpeed();
});

// ---------- UI ----------
function renderInfo() {
  const info = $("info");
  if (selected) {
    const s = towerStats(selected);
    const def = TOWERS[selected.type];
    const extra = s.splash ? ` · 범위 피해 ${s.splash}` : s.slow ? ` · 둔화 ${Math.round(s.slow * 100)}%` : "";
    info.innerHTML =
      `<span><b>${def.name} Lv${selected.level}</b> 피해 ${Math.round(s.dmg)} · 사거리 ${Math.round(s.range)} · 공격 간격 ${s.rate.toFixed(2)}s${extra}</span>` +
      (selected.level < MAX_LEVEL ? `<button id="upg">업그레이드 (U) ${upgradeCost(selected)}</button>` : `<span>최대 레벨</span>`) +
      `<button id="sell">판매 (S) +${sellValue(selected)}</button>`;
  } else if (buildType) {
    info.innerHTML = `<span><b>${TOWERS[buildType].name}</b> 설치할 칸을 누르세요 · Esc 취소</span>`;
  } else if (phase === "build") {
    const counts = {};
    for (const type of buildWave(wave + 1)) counts[type] = (counts[type] || 0) + 1;
    const desc = Object.entries(counts).map(([type, n]) => `${ENEMIES[type].name} ${n}`).join(", ");
    info.innerHTML = `<span>다음 웨이브 ${wave + 1}: ${desc}</span>`;
  } else {
    info.innerHTML = `<span>최고 기록: 웨이브 ${best}</span>`;
  }
}

function updateUi() {
  $("lives").textContent = lives;
  $("gold").textContent = gold;
  $("wave").textContent = wave;
  $("speed-btn").textContent = `속도 ${speed}x`;
  const wb = $("wave-btn");
  wb.disabled = phase === "wave";
  wb.textContent = phase === "won" || phase === "lost" ? "다시 시작" : phase === "wave" ? "진행 중…" : `웨이브 ${wave + 1} 시작 ▶`;
  document.querySelectorAll(".tower").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === buildType);
    btn.disabled = gold < TOWERS[btn.dataset.type].cost;
  });
  const upg = $("upg");
  if (upg && selected) upg.disabled = gold < upgradeCost(selected);
}

// ---------- rendering ----------
function drawMap() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      ctx.fillStyle = pathCells.has(r * COLS + c) ? "#6b5236" : (r + c) % 2 ? "#2f3d22" : "#344425";
      ctx.fillRect(c * T, r * T, T, T);
    }
  }
  ctx.strokeStyle = "#8a6a45";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  pathPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.setLineDash([]);

  // The keep at the exit — what the player is defending.
  const ky = pathPts[pathPts.length - 2].y;
  const kx = W - 30;
  ctx.fillStyle = "#8c7b6b";
  ctx.fillRect(kx, ky - 26, 30, 52);
  for (let i = 0; i < 3; i++) ctx.fillRect(kx + i * 11, ky - 34, 8, 8);
  ctx.fillStyle = "#3a2c22";
  ctx.fillRect(kx + 8, ky + 4, 14, 22);
  ctx.fillStyle = "#ff9f43";
  ctx.beginPath();
  ctx.moveTo(kx + 15, ky - 34);
  ctx.lineTo(kx + 15, ky - 50);
  ctx.lineTo(kx + 28, ky - 45);
  ctx.lineTo(kx + 15, ky - 40);
  ctx.fill();
}

function drawRange(x, y, range, ok) {
  ctx.fillStyle = ok ? "rgba(255,255,255,0.08)" : "rgba(255,60,60,0.12)";
  ctx.strokeStyle = ok ? "rgba(255,255,255,0.35)" : "rgba(255,60,60,0.5)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, range, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawTower(t, ghost) {
  const def = TOWERS[t.type];
  ctx.save();
  if (ghost) ctx.globalAlpha = 0.55;
  ctx.fillStyle = "#3b302a";
  ctx.fillRect(t.x - 16, t.y - 16, 32, 32);
  ctx.strokeStyle = t === selected ? "#fff" : "#5a4a3f";
  ctx.lineWidth = 2;
  ctx.strokeRect(t.x - 16, t.y - 16, 32, 32);
  ctx.translate(t.x, t.y);
  ctx.rotate(t.angle);
  ctx.fillStyle = "#1f1915";
  ctx.fillRect(0, -3 - (t.type === "cannon" ? 2 : 0), 16, 6 + (t.type === "cannon" ? 4 : 0));
  ctx.rotate(-t.angle);
  ctx.fillStyle = def.color;
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  for (let i = 0; i < t.level; i++) {
    ctx.beginPath();
    ctx.arc(-8 + i * 8, 12, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawEnemy(e) {
  ctx.fillStyle = e.color;
  ctx.beginPath();
  ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
  ctx.fill();
  if (e.slowT > 0) {
    ctx.strokeStyle = "#7ad3ff";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(e.x - e.r * 0.45, e.y - e.r * 0.3, e.r * 0.25, e.r * 0.25);
  ctx.fillRect(e.x + e.r * 0.2, e.y - e.r * 0.3, e.r * 0.25, e.r * 0.25);
  if (e.hp < e.maxHp) {
    const w = e.r * 2;
    ctx.fillStyle = "#300";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 7, w, 4);
    ctx.fillStyle = e.hp / e.maxHp > 0.4 ? "#7bd88f" : "#ff6b6b";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 7, w * (e.hp / e.maxHp), 4);
  }
}

function drawShot(s) {
  ctx.fillStyle = s.type === "cannon" ? "#1f1915" : TOWERS[s.type].color;
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.type === "cannon" ? 5 : 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawEffects() {
  for (const fx of effects) {
    if (fx.kind === "boom") {
      ctx.fillStyle = `rgba(255,140,40,${fx.t * 1.6})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r * (1 - fx.t), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "ring") {
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = fx.t * 2;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 30 * (1 - fx.t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.kind === "spark") {
      ctx.globalAlpha = fx.t * 2;
      ctx.fillStyle = fx.color;
      ctx.fillRect(fx.x - 2, fx.y - 2, 4, 4);
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = Math.min(1, fx.t * 2);
      ctx.fillStyle = fx.color;
      ctx.font = "bold 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(fx.text, fx.x, fx.y);
      ctx.globalAlpha = 1;
    }
  }
}

function drawOverlay() {
  if (phase !== "won" && phase !== "lost") return;
  ctx.fillStyle = "rgba(10,6,4,0.72)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = phase === "won" ? "#ffd166" : "#ff6b6b";
  ctx.font = "bold 44px system-ui, sans-serif";
  ctx.fillText(phase === "won" ? "성을 지켜냈다!" : "성이 함락되었다", W / 2, H / 2 - 20);
  ctx.fillStyle = "#f3e9dc";
  ctx.font = "18px system-ui, sans-serif";
  ctx.fillText(phase === "won" ? `남은 목숨 ${lives} · 최고 기록 웨이브 ${best}` : `웨이브 ${wave}에서 패배 · 최고 기록 웨이브 ${best}`, W / 2, H / 2 + 20);
  ctx.fillText("클릭하거나 Space로 다시 시작", W / 2, H / 2 + 52);
}

function draw() {
  drawMap();
  if (selected) drawRange(selected.x, selected.y, towerStats(selected).range, true);
  for (const t of towers) drawTower(t, false);
  if (buildType && hover && hover.c >= 0 && hover.r >= 0 && hover.c < COLS && hover.r < ROWS) {
    const ghost = { type: buildType, x: hover.c * T + T / 2, y: hover.r * T + T / 2, level: 1, angle: -Math.PI / 2 };
    const ok = canBuild(hover.c, hover.r) && gold >= TOWERS[buildType].cost;
    drawRange(ghost.x, ghost.y, TOWERS[buildType].range, ok);
    drawTower(ghost, true);
  }
  for (const e of enemies) drawEnemy(e);
  for (const s of shots) drawShot(s);
  drawEffects();
  drawOverlay();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  // Fixed sub-steps keep fast-forward from tunnelling shots past their targets.
  if (phase !== "won" && phase !== "lost") for (let i = 0; i < speed; i++) step(dt);
  updateUi();
  draw();
  requestAnimationFrame(frame);
}

reset();
requestAnimationFrame(frame);
