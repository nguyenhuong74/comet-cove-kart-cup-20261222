// Comet Cove Kart Cup — an original top-down kart racer, rebuilt 2026-12-23.
// Eight karts, three circuits, three laps a race, a three-race cup on points.
// Item boxes, drift mini-boosts, boost pads, spark pickups, live standings,
// a minimap, podium results and WebAudio sound. No assets, no libraries,
// no network: everything is drawn on one canvas from seeded randomness.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rng() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
const dist2 = (ax, ay, bx, by) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

const CIRCUITS = [
  { name: 'Comet Cove', ground: '#1d6b4a', ground2: '#185c3f', road: '#3c4657', kerb: '#e8e3d5', tree: '#14532d',
    pts: [[0,-620],[520,-560],[760,-180],[560,140],[700,520],[260,700],[-180,560],[-520,700],[-780,320],[-560,-60],[-760,-420],[-360,-640]] },
  { name: 'Ember Dunes', ground: '#c98d4b', ground2: '#b97f3e', road: '#5a4632', kerb: '#f2d8a7', tree: '#8a5a24',
    pts: [[0,-700],[420,-640],[820,-300],[620,60],[860,420],[420,680],[40,480],[-360,720],[-800,460],[-600,40],[-860,-320],[-420,-660]] },
  { name: 'Aurora Pines', ground: '#274d3d', ground2: '#1f4033', road: '#39424f', kerb: '#cfe8dd', tree: '#123527',
    pts: [[0,-560],[560,-680],[800,-120],[460,180],[720,560],[180,760],[-260,500],[-640,720],[-840,240],[-520,-140],[-720,-520],[-300,-700]] },
];
const SAMPLES = 480, ROAD_HALF = 86;
function buildTrack(circuit) {
  const p = circuit.pts, n = p.length, line = [];
  for (let i = 0; i < SAMPLES; i++) {
    const u = (i / SAMPLES) * n, k = Math.floor(u), t = u - k;
    const p0 = p[(k + n - 1) % n], p1 = p[k % n], p2 = p[(k + 1) % n], p3 = p[(k + 2) % n];
    const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    line.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]) });
  }
  for (let i = 0; i < SAMPLES; i++) {
    const a = line[(i + SAMPLES - 1) % SAMPLES], b = line[(i + 1) % SAMPLES];
    line[i].ang = Math.atan2(b.y - a.y, b.x - a.x);
    line[i].nx = -Math.sin(line[i].ang); line[i].ny = Math.cos(line[i].ang);
  }
  const trees = [];
  let guard = 0;
  while (trees.length < 130 && guard++ < 4000) {
    const x = (rng() - 0.5) * 2300, y = (rng() - 0.5) * 1900;
    let ok = true;
    for (let i = 0; i < SAMPLES; i += 6) if (dist2(x, y, line[i].x, line[i].y) < 150 * 150) { ok = false; break; }
    if (ok) trees.push({ x, y, r: 16 + rng() * 26, tone: rng() });
  }
  return { circuit, line, trees };
}

const RACERS = [
  { name: 'You', color: '#ffb340', dark: '#8a5410', skill: 1.0 },
  { name: 'Pico', color: '#ef476f', dark: '#8c2440', skill: 0.965 },
  { name: 'Mina', color: '#06d6a0', dark: '#046a50', skill: 0.975 },
  { name: 'Rocco', color: '#118ab2', dark: '#0a4d66', skill: 0.955 },
  { name: 'Suki', color: '#c77dff', dark: '#6d3ba3', skill: 0.985 },
  { name: 'Bruno', color: '#f4f1de', dark: '#8f8a72', skill: 0.945 },
  { name: 'Tala', color: '#ff7b54', dark: '#96401f', skill: 0.97 },
  { name: 'Odo', color: '#7bd88f', dark: '#3c7a49', skill: 0.95 },
];
const ITEMS = [
  { id: 'boost', label: 'Starfruit Boost', icon: '★', color: '#ffd166' },
  { id: 'shield', label: 'Bubble Shield', icon: '◎', color: '#8ecae6' },
  { id: 'slick', label: 'Puddle Slick', icon: '●', color: '#9b8ce8' },
  { id: 'magnet', label: 'Spark Magnet', icon: '✦', color: '#f9c74f' },
  { id: 'pepper', label: 'Thunder Pepper', icon: 'ϟ', color: '#ef476f' },
];
const POINTS = [15, 12, 10, 8, 6, 4, 2, 1];

let W = 1280, H = 800, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize); resize();

let audio = null, muted = false;
function beep(freq, dur, type = 'sine', gain = 0.06, slide = 0) {
  if (muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch (e) { /* sound is decoration */ }
}

const G = {
  mode: 'title', track: null, raceIndex: 0, cupPoints: RACERS.map(() => 0),
  karts: [], boxes: [], pads: [], sparks: [], slicks: [], particles: [],
  countdown: 0, raceTime: 0, message: '', messageT: 0, paused: false,
  finishedOrder: [], cam: { x: 0, y: 0 }, lastCount: 9,
};
const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Enter') advance();
  if (e.key.toLowerCase() === 'p' && (G.mode === 'race' || G.mode === 'countdown')) G.paused = !G.paused;
  if (e.key.toLowerCase() === 'm') muted = !muted;
  if (e.key.toLowerCase() === 'r' && G.mode !== 'title') startRace(G.raceIndex);
  if (e.key === ' ' && G.mode === 'race') useItem(G.karts[0]);
  if (['1','2','3'].includes(e.key) && G.mode === 'title') { G.raceIndex = Number(e.key) - 1; startRace(G.raceIndex); }
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
let mouseSteer = null;
canvas.addEventListener('pointerdown', (e) => { mouseSteer = { x: e.clientX, y: e.clientY }; if (G.mode !== 'race' && G.mode !== 'countdown') advance(); });
canvas.addEventListener('pointermove', (e) => { if (mouseSteer) mouseSteer = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointerup', () => { mouseSteer = null; });
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (G.mode === 'race') useItem(G.karts[0]); });

function setStatus(text) { statusEl.textContent = text; }
function placeOnGrid(kart, slot) {
  const line = G.track.line;
  const back = 14 + Math.floor(slot / 2) * 13;
  const idx = (SAMPLES - back) % SAMPLES, c = line[idx];
  const side = slot % 2 === 0 ? -34 : 34;
  kart.x = c.x + c.nx * side; kart.y = c.y + c.ny * side;
  kart.ang = c.ang; kart.speed = 0;
  kart.idx = idx; kart.progress = -back; kart.lap = 1;
  kart.item = null; kart.boost = 0; kart.shield = 0; kart.spin = 0;
  kart.driftCharge = 0; kart.finished = false; kart.finishTime = 0;
  kart.bestLap = 0; kart.lapStart = 0; kart.wrongWay = false; kart.sparksHeld = 0;
  kart.itemTimer = 2 + rng() * 5;
}
function startRace(index) {
  G.raceIndex = index;
  G.track = buildTrack(CIRCUITS[index]);
  G.karts = RACERS.map((r, i) => ({ ...r, id: i, ai: i > 0, lane: (rng() - 0.5) * 90, wobble: rng() * TAU }));
  const order = G.karts.map((k, i) => i).sort((a, b) => G.cupPoints[b] - G.cupPoints[a]);
  order.forEach((kartId, slot) => placeOnGrid(G.karts[kartId], slot));
  const line = G.track.line;
  const at = (frac, side) => { const c = line[Math.floor(frac * SAMPLES) % SAMPLES]; return { x: c.x + c.nx * side, y: c.y + c.ny * side, ang: c.ang }; };
  G.boxes = [];
  for (const f of [0.16, 0.42, 0.68, 0.9]) for (const s of [-42, 0, 42]) G.boxes.push({ ...at(f, s), taken: 0 });
  G.pads = [0.28, 0.55, 0.8].map((f) => ({ ...at(f, 0) }));
  G.sparks = [];
  for (let i = 0; i < 42; i++) G.sparks.push({ ...at(i / 42, Math.sin(i * 2.4) * 52), taken: false });
  G.slicks = []; G.particles = []; G.finishedOrder = [];
  G.mode = 'countdown'; G.countdown = 3.4; G.raceTime = 0; G.paused = false; G.lastCount = 9;
  G.message = CIRCUITS[index].name + ' — 3 laps'; G.messageT = 3;
  const p = G.karts[0]; G.cam.x = p.x; G.cam.y = p.y;
  setStatus('Countdown on ' + CIRCUITS[index].name + '. Lap 1 of 3.');
}
function advance() {
  if (G.mode === 'title') { G.cupPoints = RACERS.map(() => 0); startRace(0); }
  else if (G.mode === 'finish') {
    if (G.raceIndex < 2) startRace(G.raceIndex + 1);
    else { G.mode = 'cup'; setStatus('Cup complete.'); }
  } else if (G.mode === 'cup') { G.mode = 'title'; setStatus('Title screen. Press Enter to race the cup.'); }
}
function standings() {
  return [...G.karts].sort((a, b) =>
    (a.finished && b.finished) ? a.finishTime - b.finishTime
    : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
}
function grantItem(kart) {
  const place = standings().indexOf(kart), roll = rng();
  let item;
  if (place <= 1) item = roll < 0.45 ? ITEMS[2] : roll < 0.8 ? ITEMS[1] : ITEMS[0];
  else if (place <= 4) item = ITEMS[Math.floor(rng() * 4)];
  else item = roll < 0.4 ? ITEMS[0] : roll < 0.7 ? ITEMS[4] : ITEMS[3];
  kart.item = item;
  if (!kart.ai) { G.message = item.label + ' — Space to use'; G.messageT = 2.2; beep(880, 0.12, 'triangle'); }
}
function burst(kart, color, n) {
  for (let i = 0; i < n; i++) G.particles.push({
    x: kart.x, y: kart.y, vx: (rng() - 0.5) * 260, vy: (rng() - 0.5) * 260,
    life: 0.5 + rng() * 0.5, color, r: 2 + rng() * 3,
  });
}
function useItem(kart) {
  if (!kart.item || kart.finished) return;
  const item = kart.item; kart.item = null;
  if (item.id === 'boost') { kart.boost = Math.max(kart.boost, 1.5); burst(kart, '#ffd166', 16); }
  if (item.id === 'shield') kart.shield = 6;
  if (item.id === 'slick') G.slicks.push({ x: kart.x - Math.cos(kart.ang) * 34, y: kart.y - Math.sin(kart.ang) * 34, life: 14, owner: kart.id });
  if (item.id === 'magnet') { kart.boost = Math.max(kart.boost, 0.9); kart.sparksHeld += 3; burst(kart, '#f9c74f', 12); }
  if (item.id === 'pepper') {
    const ahead = standings().filter((k) => k !== kart && !k.finished && k.progress > kart.progress)
      .sort((a, b) => a.progress - b.progress)[0];
    if (ahead && ahead.shield <= 0) { ahead.spin = 1.4; burst(ahead, '#ef476f', 18); }
    else if (ahead) ahead.shield = 0;
    kart.boost = Math.max(kart.boost, 0.6);
  }
  if (!kart.ai) beep(520, 0.16, 'square', 0.04, 300);
}

// ------------------------------------------------------------------ physics
function nearestIdx(kart) {
  const line = G.track.line;
  let best = kart.idx, bestD = Infinity;
  for (let o = -30; o <= 60; o++) {
    const i = (kart.idx + o + SAMPLES) % SAMPLES;
    const d = dist2(kart.x, kart.y, line[i].x, line[i].y);
    if (d < bestD) { bestD = d; best = i; }
  }
  let delta = best - kart.idx;
  if (delta > SAMPLES / 2) delta -= SAMPLES;
  if (delta < -SAMPLES / 2) delta += SAMPLES;
  kart.progress += delta;
  kart.idx = best;
  kart.offRoad = Math.sqrt(bestD) > ROAD_HALF;
  kart.wrongWay = Math.abs(angDiff(kart.ang, line[best].ang)) > 2.2 && kart.speed > 60;
  const lap = Math.floor(kart.progress / SAMPLES) + 1;
  if (lap > kart.lap && !kart.finished) {
    const lapTime = G.raceTime - kart.lapStart;
    if (kart.lap >= 1 && lapTime > 5 && (!kart.bestLap || lapTime < kart.bestLap)) kart.bestLap = lapTime;
    kart.lapStart = G.raceTime; kart.lap = lap;
    if (!kart.ai && lap <= 3) { G.message = lap === 3 ? 'Final lap!' : 'Lap ' + lap; G.messageT = 2; beep(990, 0.15, 'triangle'); }
    if (lap > 3) finishKart(kart);
  }
}
function finishKart(kart) {
  kart.finished = true; kart.finishTime = G.raceTime;
  G.finishedOrder.push(kart);
  if (!kart.ai) { G.message = 'Finished P' + G.finishedOrder.length + '!'; G.messageT = 3; beep(784, 0.3, 'triangle'); }
  if (G.karts[0].finished || G.finishedOrder.length >= 7) {
    // Fill remaining places by progress, award cup points once.
    for (const k of standings()) if (!G.finishedOrder.includes(k)) G.finishedOrder.push(k);
    G.finishedOrder.forEach((k, i) => { G.cupPoints[k.id] += POINTS[i]; });
    G.mode = 'finish';
    setStatus('Race finished. You placed P' + (G.finishedOrder.indexOf(G.karts[0]) + 1) + ' on ' + CIRCUITS[G.raceIndex].name + '.');
  }
}
function driveKart(kart, dt, input) {
  const top = (kart.ai ? 392 * kart.skill : 405) * (kart.boost > 0 ? 1.42 : 1) * (kart.offRoad ? 0.55 : 1);
  if (kart.spin > 0) {
    kart.spin -= dt; kart.ang += dt * 9; kart.speed = Math.max(0, kart.speed - 420 * dt);
  } else {
    const steerAuthority = clamp(Math.abs(kart.speed) / 160, 0, 1);
    const drifting = input.drift && Math.abs(input.steer) > 0.1 && kart.speed > 190;
    kart.ang += input.steer * dt * (drifting ? 3.1 : 2.25) * steerAuthority * (kart.speed < 0 ? -1 : 1);
    if (drifting) {
      kart.driftCharge = Math.min(1.6, kart.driftCharge + dt);
      if (rng() < 0.7) G.particles.push({ x: kart.x - Math.cos(kart.ang) * 16, y: kart.y - Math.sin(kart.ang) * 16,
        vx: (rng() - 0.5) * 90, vy: (rng() - 0.5) * 90, life: 0.35, color: kart.driftCharge > 0.8 ? '#ffd166' : '#cfe8ff', r: 2.5 });
      kart.speed -= 55 * dt;
    } else if (kart.driftCharge > 0.45) {
      kart.boost = Math.max(kart.boost, kart.driftCharge * 0.75); kart.driftCharge = 0;
      burst(kart, '#ffd166', 10);
    } else kart.driftCharge = 0;
    if (input.throttle > 0) kart.speed += 330 * dt * input.throttle;
    else if (input.throttle < 0) kart.speed += (kart.speed > 20 ? -460 : -190) * dt;
    else kart.speed -= kart.speed * 0.55 * dt;
  }
  kart.speed = clamp(kart.speed, -130, top);
  if (kart.boost > 0) { kart.boost -= dt; kart.speed = Math.min(top, kart.speed + 520 * dt); }
  if (kart.shield > 0) kart.shield -= dt;
  kart.x += Math.cos(kart.ang) * kart.speed * dt;
  kart.y += Math.sin(kart.ang) * kart.speed * dt;
  nearestIdx(kart);
  // Pickups and hazards.
  for (const box of G.boxes) {
    if (box.taken > 0) continue;
    if (dist2(kart.x, kart.y, box.x, box.y) < 34 * 34) { box.taken = 6; if (!kart.item) grantItem(kart); }
  }
  for (const pad of G.pads) if (dist2(kart.x, kart.y, pad.x, pad.y) < 46 * 46) kart.boost = Math.max(kart.boost, 0.85);
  for (const s of G.sparks) {
    if (!s.taken && dist2(kart.x, kart.y, s.x, s.y) < 26 * 26) {
      s.taken = true; kart.sparksHeld++;
      if (!kart.ai) beep(1320, 0.07, 'sine', 0.035);
    }
  }
  for (const slick of G.slicks) {
    if (slick.owner !== kart.id && kart.spin <= 0 && dist2(kart.x, kart.y, slick.x, slick.y) < 30 * 30) {
      if (kart.shield > 0) kart.shield = 0; else { kart.spin = 1.2; burst(kart, '#9b8ce8', 12); }
      slick.life = 0;
    }
  }
}
function aiInput(kart, dt) {
  const line = G.track.line;
  const look = Math.round(16 + kart.speed * 0.055);
  const c = line[(kart.idx + look) % SAMPLES];
  const lane = kart.lane + Math.sin(G.raceTime * 0.35 + kart.wobble) * 26;
  const tx = c.x + c.nx * lane, ty = c.y + c.ny * lane;
  const want = Math.atan2(ty - kart.y, tx - kart.x);
  const diff = angDiff(want, kart.ang);
  // Rubber-banding keeps the pack honest but beatable.
  const gap = kart.progress - G.karts[0].progress;
  const pace = clamp(1 - gap * 0.00045, 0.93, 1.07);
  kart.itemTimer -= dt;
  if (kart.item && kart.itemTimer <= 0) { useItem(kart); kart.itemTimer = 3 + rng() * 6; }
  return {
    steer: clamp(diff * 2.4, -1, 1),
    throttle: Math.abs(diff) > 1.15 ? 0.25 : pace,
    drift: Math.abs(diff) > 0.55 && kart.speed > 240,
  };
}
function playerInput() {
  let steer = 0, throttle = 0;
  if (keys['arrowleft'] || keys['a']) steer -= 1;
  if (keys['arrowright'] || keys['d']) steer += 1;
  if (keys['arrowup'] || keys['w']) throttle = 1;
  if (keys['arrowdown'] || keys['s']) throttle = -1;
  if (mouseSteer) {
    throttle = 1;
    steer = clamp((mouseSteer.x - W / 2) / (W * 0.22), -1, 1);
  }
  return { steer, throttle, drift: !!(keys['shift']) };
}
function separateKarts() {
  for (let i = 0; i < G.karts.length; i++) for (let j = i + 1; j < G.karts.length; j++) {
    const a = G.karts[i], b = G.karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < 38 * 38) {
      const d = Math.sqrt(d2), push = (38 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      const slower = Math.min(a.speed, b.speed);
      a.speed = Math.max(slower, a.speed - 26); b.speed = Math.max(slower, b.speed - 26);
    }
  }
}
function update(dt) {
  if (G.messageT > 0) G.messageT -= dt;
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter((p) => p.life > 0);
  if (G.paused || G.frozen) return;
  if (G.mode === 'countdown') {
    G.countdown -= dt;
    const n = Math.ceil(G.countdown - 0.4);
    if (n !== G.lastCount && n >= 0) { G.lastCount = n; beep(n === 0 ? 1046 : 523, n === 0 ? 0.4 : 0.16, 'square', 0.05); }
    if (G.countdown <= 0.4) { G.mode = 'race'; G.message = 'GO!'; G.messageT = 1.1; setStatus('Racing on ' + CIRCUITS[G.raceIndex].name + '. Lap 1 of 3.'); }
    return;
  }
  if (G.mode !== 'race') return;
  G.raceTime += dt;
  for (const box of G.boxes) if (box.taken > 0) box.taken -= dt;
  for (const s of G.slicks) s.life -= dt;
  G.slicks = G.slicks.filter((s) => s.life > 0);
  for (const kart of G.karts) {
    if (kart.finished) { kart.speed = Math.max(0, kart.speed - 200 * dt); kart.x += Math.cos(kart.ang) * kart.speed * dt; kart.y += Math.sin(kart.ang) * kart.speed * dt; continue; }
    driveKart(kart, dt, kart.ai ? aiInput(kart, dt) : playerInput());
  }
  separateKarts();
  const p = G.karts[0];
  const lookX = p.x + Math.cos(p.ang) * 90, lookY = p.y + Math.sin(p.ang) * 90;
  G.cam.x += (lookX - G.cam.x) * Math.min(1, dt * 4.5);
  G.cam.y += (lookY - G.cam.y) * Math.min(1, dt * 4.5);
  const place = standings().indexOf(p) + 1;
  setStatus('Racing on ' + CIRCUITS[G.raceIndex].name + '. Lap ' + Math.min(3, p.lap) + ' of 3, position P' + place + ' of 8.');
}

// ------------------------------------------------------------------ drawing
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawWorld() {
  const { circuit, line, trees } = G.track;
  ctx.fillStyle = circuit.ground; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 - G.cam.x, H / 2 - G.cam.y);
  // Mown stripes on the infield.
  ctx.fillStyle = circuit.ground2;
  for (let i = -6; i < 7; i++) if (i % 2 === 0) ctx.fillRect(i * 220 - 110, -1150, 220, 2300);
  for (const t of trees) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(t.x + 6, t.y + 8, t.r, t.r * 0.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = circuit.tree;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,' + (0.05 + t.tone * 0.1) + ')';
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, TAU); ctx.fill();
  }
  const strokeLine = (width, style, dash) => {
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    line.forEach((c, i) => i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y));
    ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  };
  strokeLine(ROAD_HALF * 2 + 22, circuit.kerb);
  strokeLine(ROAD_HALF * 2 + 22, '#c0392b', [46, 46]);
  strokeLine(ROAD_HALF * 2, circuit.road);
  strokeLine(5, 'rgba(255,255,255,0.55)', [34, 40]);
  // Start line chequers.
  const s0 = line[0];
  ctx.save(); ctx.translate(s0.x, s0.y); ctx.rotate(s0.ang);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 8; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#111' : '#fff';
    ctx.fillRect(r * 16 - 16, -ROAD_HALF + c * (ROAD_HALF * 2 / 8), 16, ROAD_HALF * 2 / 8);
  }
  ctx.restore();
  for (const pad of G.pads) {
    ctx.save(); ctx.translate(pad.x, pad.y); ctx.rotate(pad.ang);
    ctx.fillStyle = 'rgba(255,209,102,0.85)';
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 34 - 12, -44); ctx.lineTo(i * 34 + 16, 0); ctx.lineTo(i * 34 - 12, 44); ctx.lineTo(i * 34 - 2, 0); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  const bob = Math.sin(performance.now() / 280) * 4;
  for (const s of G.sparks) {
    if (s.taken) continue;
    ctx.fillStyle = '#ffe66d'; ctx.save(); ctx.translate(s.x, s.y + bob * 0.4); ctx.rotate(performance.now() / 500);
    ctx.fillRect(-3, -9, 6, 18); ctx.fillRect(-9, -3, 18, 6); ctx.restore();
  }
  for (const slick of G.slicks) {
    ctx.fillStyle = 'rgba(70,52,140,0.75)';
    ctx.beginPath(); ctx.ellipse(slick.x, slick.y, 30, 20, slick.x * 0.01, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(200,190,255,0.5)';
    ctx.beginPath(); ctx.ellipse(slick.x - 8, slick.y - 5, 12, 6, 0, 0, TAU); ctx.fill();
  }
  for (const box of G.boxes) {
    if (box.taken > 0) continue;
    ctx.save(); ctx.translate(box.x, box.y + bob); ctx.rotate(Math.sin(performance.now() / 400 + box.x) * 0.25);
    ctx.fillStyle = 'rgba(142,202,230,0.9)'; roundRect(-17, -17, 34, 34, 8); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; roundRect(-17, -17, 34, 34, 8); ctx.stroke();
    ctx.fillStyle = '#123'; ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1); ctx.restore();
  }
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life * 1.6, 0, 1); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const kart of sorted) drawKart(kart);
  ctx.restore();
}
function drawKart(kart) {
  ctx.save(); ctx.translate(kart.x, kart.y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(3, 6, 24, 15, kart.ang, 0, TAU); ctx.fill();
  ctx.rotate(kart.ang);
  if (kart.boost > 0) {
    const flame = 22 + Math.sin(performance.now() / 40) * 8;
    const grad = ctx.createLinearGradient(-18, 0, -18 - flame, 0);
    grad.addColorStop(0, '#fff3b0'); grad.addColorStop(0.5, '#ffb340'); grad.addColorStop(1, 'rgba(239,71,111,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.moveTo(-16, -8); ctx.lineTo(-18 - flame, 0); ctx.lineTo(-16, 8); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#1c1c22';
  for (const [wx, wy] of [[13,-15],[13,15],[-14,-15],[-14,15]]) { roundRect(wx - 7, wy - 5, 14, 10, 4); ctx.fill(); }
  ctx.fillStyle = kart.color; roundRect(-20, -14, 42, 28, 10); ctx.fill();
  ctx.fillStyle = kart.dark; roundRect(-20, -14, 16, 28, 8); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; roundRect(6, -11, 13, 22, 6); ctx.fill();
  ctx.fillStyle = kart.dark; ctx.beginPath(); ctx.arc(-2, 0, 10, 0, TAU); ctx.fill();
  ctx.fillStyle = kart.color; ctx.beginPath(); ctx.arc(-2, 0, 8.5, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(20,30,50,0.9)'; roundRect(1, -6, 6, 12, 3); ctx.fill();
  ctx.restore();
  if (kart.shield > 0) {
    ctx.strokeStyle = 'rgba(142,202,230,0.9)'; ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(142,202,230,0.18)';
    ctx.beginPath(); ctx.arc(kart.x, kart.y, 34, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (!kart.ai) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('▼ YOU', kart.x, kart.y - 34);
  }
}
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(10,18,34,0.78)'; roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; roundRect(x, y, w, h, 14); ctx.stroke();
}
function fmtTime(t) {
  if (!t) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}
function drawHud() {
  const p = G.karts[0], place = standings().indexOf(p) + 1;
  panel(18, 18, 252, 118);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 21px system-ui';
  ctx.fillText(CIRCUITS[G.raceIndex].name, 36, 50);
  ctx.font = '600 17px system-ui'; ctx.fillStyle = '#cfe8ff';
  ctx.fillText('Lap ' + Math.min(3, p.lap) + ' / 3    P' + place + ' of 8', 36, 78);
  ctx.fillText('Time ' + fmtTime(G.raceTime) + '   Best ' + fmtTime(p.bestLap), 36, 104);
  ctx.fillStyle = '#ffe66d';
  ctx.fillText('✦ ' + p.sparksHeld + ' sparks', 36, 128);
  // Standings.
  panel(W - 216, 18, 198, 8 * 25 + 44);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 16px system-ui';
  ctx.fillText('Standings', W - 198, 46);
  standings().forEach((k, i) => {
    const y = 72 + i * 25;
    ctx.fillStyle = k.color; roundRect(W - 198, y - 13, 16, 16, 4); ctx.fill();
    ctx.fillStyle = k.ai ? '#e8eef7' : '#ffd166';
    ctx.font = (k.ai ? '600 ' : 'bold ') + '15px system-ui';
    ctx.fillText((i + 1) + '. ' + k.name, W - 174, y);
    ctx.textAlign = 'right'; ctx.fillText(G.cupPoints[k.id] + ' pts', W - 34, y); ctx.textAlign = 'left';
  });
  // Item slot + speed.
  panel(18, H - 108, 196, 90);
  ctx.fillStyle = '#cfe8ff'; ctx.font = 'bold 14px system-ui';
  ctx.fillText('ITEM  [Space]', 34, H - 82);
  if (p.item) {
    ctx.fillStyle = p.item.color; ctx.font = 'bold 34px system-ui';
    ctx.fillText(p.item.icon, 34, H - 42);
    ctx.font = '600 14px system-ui'; ctx.fillStyle = '#fff';
    ctx.fillText(p.item.label, 72, H - 42);
  } else { ctx.fillStyle = '#7d8aa0'; ctx.font = '600 16px system-ui'; ctx.fillText('— empty —', 34, H - 42); }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff'; ctx.font = 'bold 40px system-ui';
  ctx.fillText(Math.round(Math.abs(p.speed) * 0.36) + '', W - 96, H - 44);
  ctx.font = '600 16px system-ui'; ctx.fillStyle = '#cfe8ff';
  ctx.fillText('km/h', W - 30, H - 44); ctx.textAlign = 'left';
  if (p.driftCharge > 0.1) {
    panel(W / 2 - 110, H - 64, 220, 34);
    ctx.fillStyle = p.driftCharge > 0.8 ? '#ffd166' : '#8ecae6';
    roundRect(W / 2 - 98, H - 52, 196 * clamp(p.driftCharge / 1.2, 0, 1), 10, 5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('DRIFT BOOST', W / 2, H - 36); ctx.textAlign = 'left';
  }
  drawMinimap();
  if (p.wrongWay && G.mode === 'race') banner('WRONG WAY!', '#ef476f');
  else if (G.messageT > 0 && G.message && G.mode === 'race') banner(G.message, '#fff');
  if (G.mode === 'countdown') {
    const n = Math.ceil(G.countdown - 0.4);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = n <= 3 - i ? '#ef476f' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(W / 2 - 70 + i * 70, 120, 26, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 4; ctx.stroke();
    }
    banner(n > 0 ? String(n) : 'GO!', '#ffd166');
  }
  if (G.paused) banner('PAUSED — P to resume', '#fff');
}
function banner(text, color) {
  ctx.font = 'bold 44px system-ui'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  const w = ctx.measureText(text).width + 56;
  roundRect(W / 2 - w / 2, 168, w, 64, 16); ctx.fill();
  ctx.fillStyle = color; ctx.fillText(text, W / 2, 214); ctx.textAlign = 'left';
}
function drawMinimap() {
  const mw = 190, mh = 150, x = W - mw - 18, y = H - mh - 86;
  panel(x, y, mw, mh);
  const line = G.track.line;
  const sx = (v) => x + mw / 2 + v * 0.095, sy = (v) => y + mh / 2 + v * 0.085;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath();
  line.forEach((c, i) => i === 0 ? ctx.moveTo(sx(c.x), sy(c.y)) : ctx.lineTo(sx(c.x), sy(c.y)));
  ctx.closePath(); ctx.stroke();
  for (const k of G.karts) {
    ctx.fillStyle = k.color;
    ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.ai ? 4 : 6, 0, TAU); ctx.fill();
    if (!k.ai) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}
function drawTitle() {
  G.track = G.track || buildTrack(CIRCUITS[0]);
  if (!G.karts.length) { startRace(0); G.mode = 'title'; setStatus('Title screen. Press Enter to race the cup.'); }
  G.cam.x = Math.cos(performance.now() / 9000) * 260;
  G.cam.y = Math.sin(performance.now() / 7000) * 200;
  drawWorld();
  ctx.fillStyle = 'rgba(8,14,28,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd166'; ctx.font = 'bold 76px system-ui';
  ctx.fillText('COMET COVE', W / 2, H * 0.3);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 76px system-ui';
  ctx.fillText('KART CUP', W / 2, H * 0.3 + 82);
  ctx.font = '600 22px system-ui'; ctx.fillStyle = '#cfe8ff';
  ctx.fillText('3 circuits · 8 karts · 3 laps · items, drifts and boost pads', W / 2, H * 0.3 + 132);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui';
  ctx.fillText('Press Enter or click to race', W / 2, H * 0.62);
  ctx.font = '600 18px system-ui'; ctx.fillStyle = '#cfe8ff';
  ctx.fillText('Arrows / WASD drive · Shift drift · Space item · mouse hold steers', W / 2, H * 0.62 + 38);
  ctx.fillText('P pause · R restart · M mute · 1/2/3 pick a circuit', W / 2, H * 0.62 + 66);
  ctx.textAlign = 'left';
}
function drawResults(cupFinal) {
  drawWorld();
  ctx.fillStyle = 'rgba(8,14,28,0.62)'; ctx.fillRect(0, 0, W, H);
  const order = cupFinal
    ? [...G.karts].sort((a, b) => G.cupPoints[b.id] - G.cupPoints[a.id])
    : G.finishedOrder;
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd166'; ctx.font = 'bold 52px system-ui';
  ctx.fillText(cupFinal ? 'CUP CHAMPION: ' + order[0].name.toUpperCase() : CIRCUITS[G.raceIndex].name + ' — Results', W / 2, 108);
  // Podium blocks for the top three.
  const heights = [150, 104, 76], xs = [W / 2, W / 2 - 190, W / 2 + 190];
  [0, 1, 2].forEach((rank) => {
    const k = order[rank]; if (!k) return;
    const base = 430, h = heights[rank];
    ctx.fillStyle = k.color; roundRect(xs[rank] - 74, base - h, 148, h, 10); ctx.fill();
    ctx.fillStyle = '#123'; ctx.font = 'bold 44px system-ui';
    ctx.fillText(String(rank + 1), xs[rank], base - h + 58);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui';
    ctx.fillText(k.name, xs[rank], base - h - 48);
    ctx.font = '600 18px system-ui'; ctx.fillStyle = '#cfe8ff';
    ctx.fillText(cupFinal ? G.cupPoints[k.id] + ' pts' : '+' + POINTS[rank] + ' pts', xs[rank], base - h - 20);
  });
  ctx.font = '600 20px system-ui';
  order.slice(3).forEach((k, i) => {
    ctx.fillStyle = k.ai ? '#e8eef7' : '#ffd166';
    ctx.fillText((i + 4) + '.  ' + k.name + '   —   ' + G.cupPoints[k.id] + ' cup pts', W / 2, 492 + i * 34);
  });
  ctx.fillStyle = '#fff'; ctx.font = 'bold 24px system-ui';
  ctx.fillText(cupFinal ? 'Press Enter for the title screen'
    : G.raceIndex < 2 ? 'Press Enter — next: ' + CIRCUITS[G.raceIndex + 1].name : 'Press Enter for the cup result', W / 2, H - 56);
  ctx.textAlign = 'left';
}
function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (G.mode === 'title') drawTitle();
  else if (G.mode === 'finish') drawResults(false);
  else if (G.mode === 'cup') drawResults(true);
  else { drawWorld(); drawHud(); }
}

// ------------------------------------------------------- screenshot staging
// ?shot=grid|race|items|finish stages a deterministic scene for screenshots.
function stageShot(kind) {
  G.frozen = true;
  startRace(kind === 'race' ? 1 : kind === 'items' ? 2 : 0);
  const line = G.track.line;
  const put = (kart, frac, side, progress) => {
    const idx = Math.floor(frac * SAMPLES) % SAMPLES, c = line[idx];
    kart.x = c.x + c.nx * side; kart.y = c.y + c.ny * side; kart.ang = c.ang;
    kart.idx = idx; kart.progress = progress; kart.speed = 330;
  };
  if (kind === 'grid') {
    G.countdown = 2.4; G.message = CIRCUITS[0].name + ' — 3 laps'; G.messageT = 3;
    setStatus('Countdown on Comet Cove. Lap 1 of 3.');
  } else if (kind === 'race' || kind === 'items') {
    G.mode = 'race'; G.raceTime = 74.2;
    G.karts.forEach((k, i) => {
      put(k, 0.34 + i * 0.012, Math.sin(i * 1.7) * 44, SAMPLES + 160 - i * 9);
      k.lap = 2; k.bestLap = 38.4;
    });
    const p = G.karts[0];
    put(p, 0.385, -18, SAMPLES + 185); p.item = ITEMS[0]; p.sparksHeld = 6;
    p.driftCharge = 0.95; p.boost = kind === 'race' ? 0.8 : 0;
    if (kind === 'items') {
      p.item = ITEMS[1]; p.shield = 5;
      G.slicks.push({ x: p.x + Math.cos(p.ang) * 90, y: p.y + Math.sin(p.ang) * 90, life: 10, owner: 3 });
      burst(G.karts[2], '#f9c74f', 14);
    } else burst(p, '#ffd166', 12);
    G.cam.x = p.x; G.cam.y = p.y;
    G.message = kind === 'race' ? 'Lap 2 — drift boost ready!' : 'Item boxes ahead!';
    G.messageT = 3;
    setStatus('Racing on ' + CIRCUITS[G.raceIndex].name + '. Lap 2 of 3, position P1 of 8.');
  } else if (kind === 'finish') {
    G.mode = 'race'; G.raceTime = 118.6;
    G.finishedOrder = [...G.karts].sort((a, b) => (a.id === 0 ? -1 : b.id === 0 ? 1 : a.id - b.id));
    G.finishedOrder.forEach((k, i) => { k.finished = true; G.cupPoints[k.id] = POINTS[i] + (i === 0 ? 12 : 0); });
    G.mode = 'finish';
    setStatus('Race finished. You placed P1 on Comet Cove.');
  }
}
if (SHOT) stageShot(SHOT);
else setStatus('Title screen. Press Enter to race the cup.');

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
