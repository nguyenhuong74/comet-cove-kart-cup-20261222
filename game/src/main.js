// Comet Cove Kart Cup — an original top-down kart racer in one canvas file.
// Eight karts, three hand-drawn circuits, item boxes, drift boosts, sparks,
// a three-race cup, AI rivals with their own lines and item habits, a minimap,
// standings, lap timing and synthesized sound. No assets, no network: every
// shape is drawn here and every sound is made with WebAudio.
//
// Drive: Arrows / WASD. Drift: Shift (hold through a corner, release for a
// mini-boost). Item: Space or right-click. Mouse: hold to accelerate and
// move to steer. P pause, R restart race, M mute, 1/2/3 pick a circuit.
// ?seed=N fixes rival behaviour. ?shot=grid|race|items|finish stages a scene.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = Number.parseInt(params.get('seed') ?? '', 10);
if (!Number.isInteger(seed)) seed = Math.floor(Math.random() * 1e9);
let rngState = seed >>> 0 || 1;
function rand() { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; }
function randRange(a, b) { return a + rand() * (b - a); }
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function fmtTime(s) {
  if (!isFinite(s) || s == null) return '--:--.-';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return m + ':' + sec.toFixed(1).padStart(4, '0');
}

// ---------------------------------------------------------------- circuits
// Control points are traced by a closed Catmull-Rom spline. Each circuit has
// its own palette, scenery kind, width and item / boost-pad placement.
const TRACKS = [
  {
    name: 'Comet Cove', sub: 'Lantern harbour · gentle sweepers', laps: 3, width: 196,
    sky: '#173a5e', ground: '#2e7d5b', ground2: '#35916a', road: '#3c4457', deco: 'harbour',
    points: [[0,-760],[520,-820],[980,-560],[900,-120],[1180,260],[820,620],[300,520],[-80,820],[-620,760],[-980,380],[-760,-60],[-1080,-420],[-620,-700]],
    items: [0.16, 0.47, 0.78], pads: [0.30, 0.63, 0.92],
  },
  {
    name: 'Ember Dunes', sub: 'Sunset canyon · tight switchbacks', laps: 3, width: 176,
    sky: '#4a2440', ground: '#c97e46', ground2: '#d98f52', road: '#5a4250', deco: 'dunes',
    points: [[0,-820],[420,-640],[300,-260],[760,-120],[1080,220],[640,420],[760,820],[180,700],[-160,940],[-700,700],[-520,300],[-1020,120],[-860,-380],[-420,-560]],
    items: [0.12, 0.38, 0.58, 0.85], pads: [0.24, 0.70],
  },
  {
    name: 'Aurora Pines', sub: 'Night forest · icy fast bends', laps: 3, width: 186,
    sky: '#101d3d', ground: '#274b5e', ground2: '#2f5a6b', road: '#39415e', deco: 'pines',
    points: [[0,-860],[640,-760],[1080,-300],[720,40],[1040,520],[420,820],[-60,560],[-520,860],[-1040,520],[-820,60],[-1160,-360],[-560,-640]],
    items: [0.18, 0.44, 0.72], pads: [0.08, 0.34, 0.60, 0.88],
  },
];
const SAMPLES = 720;

function buildTrack(def) {
  const pts = def.points, n = pts.length, samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const u = (i / SAMPLES) * n, k = Math.floor(u), t = u - k;
    const p0 = pts[(k - 1 + n) % n], p1 = pts[k % n], p2 = pts[(k + 1) % n], p3 = pts[(k + 2) % n];
    const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    samples.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]) });
  }
  let length = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const a = samples[i], b = samples[(i + 1) % SAMPLES];
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
    a.nx = -Math.sin(a.angle); a.ny = Math.cos(a.angle);
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  // Deterministic scenery scattered beside the road, never on it.
  const deco = [];
  let s = 1234567 + def.name.length * 99991;
  const sr = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 260; i++) {
    const idx = Math.floor(sr() * SAMPLES), side = sr() < 0.5 ? -1 : 1;
    const off = def.width / 2 + 70 + sr() * 420, a = samples[idx];
    deco.push({ x: a.x + a.nx * off * side, y: a.y + a.ny * off * side, r: 16 + sr() * 42, kind: Math.floor(sr() * 4), hue: sr() });
  }
  const boxes = [];
  for (const f of def.items) for (const lane of [-0.55, 0, 0.55]) {
    const a = samples[Math.floor(f * SAMPLES) % SAMPLES];
    boxes.push({ x: a.x + a.nx * lane * def.width * 0.62, y: a.y + a.ny * lane * def.width * 0.62, timer: 0, phase: rand() * TAU });
  }
  const sparks = [];
  for (const f of [0.05, 0.24, 0.36, 0.55, 0.67, 0.83, 0.95]) {
    for (let j = 0; j < 5; j++) {
      const a = samples[(Math.floor(f * SAMPLES) + j * 7) % SAMPLES];
      const lane = Math.sin(j * 1.2) * 0.45;
      sparks.push({ x: a.x + a.nx * lane * def.width * 0.62, y: a.y + a.ny * lane * def.width * 0.62, taken: false, phase: j });
    }
  }
  const pads = def.pads.map((f) => {
    const a = samples[Math.floor(f * SAMPLES) % SAMPLES];
    return { x: a.x, y: a.y, angle: a.angle };
  });
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const a of samples) { minX = Math.min(minX, a.x); maxX = Math.max(maxX, a.x); minY = Math.min(minY, a.y); maxY = Math.max(maxY, a.y); }
  return { def, samples, length, deco, boxes, sparks, pads, bounds: { minX, minY, maxX, maxY } };
}

// ---------------------------------------------------------------- racers
const RACERS = [
  { name: 'YOU', body: '#ffb340', trim: '#20304f', helmet: '#fff3d6' },
  { name: 'Pip', body: '#4fc3f7', trim: '#173a5e', helmet: '#e1f5fe' },
  { name: 'Miso', body: '#ff7a9e', trim: '#5e1730', helmet: '#ffe4ec' },
  { name: 'Juno', body: '#9be15d', trim: '#2c4a17', helmet: '#f1f8e9' },
  { name: 'Taro', body: '#b388ff', trim: '#311b5e', helmet: '#ede7f6' },
  { name: 'Wren', body: '#ffd54f', trim: '#5e4300', helmet: '#fff8e1' },
  { name: 'Nori', body: '#4db6ac', trim: '#0d3b38', helmet: '#e0f2f1' },
  { name: 'Sola', body: '#ff8a65', trim: '#5e2413', helmet: '#fbe9e7' },
];
const ITEMS = {
  boost: { label: 'Starfruit Boost', icon: '★', color: '#ffb340' },
  shield: { label: 'Bubble Shield', icon: '◎', color: '#7fd8ff' },
  slick: { label: 'Puddle Slick', icon: '●', color: '#8d9bb5' },
  magnet: { label: 'Spark Magnet', icon: '⌒', color: '#ff7a9e' },
  pepper: { label: 'Thunder Pepper', icon: 'ϟ', color: '#ffe14d' },
};
const POINTS = [15, 12, 10, 8, 6, 4, 2, 1];

let W = 1280, H = 800, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize); resize();

const G = {
  screen: 'title', trackIndex: 0, track: null, karts: [], particles: [], slicks: [],
  countdown: 0, raceTime: 0, message: '', messageT: 0, shake: 0, muted: false,
  cup: RACERS.map(() => 0), cupRace: 0, results: [], pausedFrom: 'race', time: 0,
  best: {}, lastLapAt: 0, lapTimes: [], confetti: [],
};
try { G.best = JSON.parse(localStorage.getItem('comet-cove-best') || '{}'); } catch { G.best = {}; }

function makeKart(i, track) {
  // Two-wide starting grid behind the line, player in the last slot so the
  // whole field is there to chase. Slot order shuffles the rivals.
  const row = Math.floor(i / 2), col = i % 2;
  const idx = (SAMPLES - 14 - row * 11 + SAMPLES) % SAMPLES;
  const a = track.samples[idx], lane = (col === 0 ? -0.38 : 0.38) * track.def.width * 0.62;
  return {
    i, name: RACERS[i].name, isPlayer: i === 0,
    x: a.x + a.nx * lane, y: a.y + a.ny * lane, angle: a.angle,
    vx: 0, vy: 0, speed: 0, idx, prevIdx: idx, total: idx - SAMPLES,
    lap: 1, place: i + 1, item: null, roulette: 0, boost: 0, shield: 0,
    spin: 0, slow: 0, magnet: 0, sparks: 0, drift: 0, drifting: false,
    skill: i === 0 ? 1 : randRange(0.90, 1.005), lanePref: randRange(-0.5, 0.5),
    wobble: rand() * TAU, itemTimer: randRange(2, 6), finished: false, finishTime: null,
    offroad: false, steerVis: 0, lapStart: 0, bestLap: null,
  };
}

function setupRace(trackIndex) {
  G.trackIndex = trackIndex;
  G.track = buildTrack(TRACKS[trackIndex]);
  rngState = (seed + trackIndex * 7919 + G.cupRace * 104729) >>> 0 || 1;
  // Player last on the grid; rivals shuffled ahead.
  const order = [1, 2, 3, 4, 5, 6, 7].sort(() => rand() - 0.5);
  G.karts = [];
  order.forEach((racer, slot) => { const k = makeKart(racer, G.track); placeOnGrid(k, slot); G.karts.push(k); });
  const player = makeKart(0, G.track); placeOnGrid(player, 7); G.karts.push(player);
  G.particles = []; G.slicks = []; G.confetti = [];
  G.raceTime = 0; G.countdown = 3.6; G.message = ''; G.messageT = 0;
  G.lapTimes = []; G.lastLapAt = 0; G.results = [];
  updatePlaces();
}
function placeOnGrid(k, slot) {
  const row = Math.floor(slot / 2), col = slot % 2;
  const idx = (SAMPLES - 14 - row * 11 + SAMPLES) % SAMPLES;
  const a = G.track.samples[idx], lane = (col === 0 ? -0.38 : 0.38) * G.track.def.width * 0.62;
  k.x = a.x + a.nx * lane; k.y = a.y + a.ny * lane; k.angle = a.angle;
  k.idx = idx; k.prevIdx = idx; k.total = idx - SAMPLES;
}
const player = () => G.karts.find((k) => k.isPlayer);
function say(msg) { G.message = msg; G.messageT = 2.6; statusEl.textContent = msg; }

// ---------------------------------------------------------------- sound
let AC = null, engineOsc = null, engineGain = null, musicAt = 0, musicStep = 0;
function audio() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch { AC = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.12, delay = 0, slide = 0) {
  if (!AC || G.muted) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  beep: (go) => tone(go ? 880 : 440, go ? 0.5 : 0.18, 'square', 0.08),
  pickup: () => { tone(880, 0.12, 'sine', 0.1); tone(1318, 0.16, 'sine', 0.1, 0.07); },
  spark: () => tone(1568, 0.08, 'triangle', 0.05),
  boost: () => tone(300, 0.45, 'sawtooth', 0.07, 0, 700),
  spin: () => tone(700, 0.5, 'square', 0.06, 0, -520),
  shield: () => tone(520, 0.3, 'sine', 0.09, 0, 260),
  lap: () => { tone(659, 0.14, 'triangle', 0.1); tone(988, 0.22, 'triangle', 0.1, 0.12); },
  finish: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.34, 'triangle', 0.11, i * 0.14)),
  bump: () => tone(120, 0.12, 'square', 0.07),
};
const MELODY = [523, 587, 659, 784, 659, 587, 523, 587, 440, 523, 587, 659, 587, 523, 440, 392];
function music(dt) {
  if (!AC || G.muted || G.screen !== 'race') return;
  musicAt -= dt;
  if (musicAt <= 0) {
    musicAt = 0.24;
    tone(MELODY[musicStep % MELODY.length], 0.2, 'triangle', 0.028);
    if (musicStep % 4 === 0) tone(196, 0.4, 'sine', 0.035);
    musicStep++;
  }
}

// ---------------------------------------------------------------- input
const keys = new Set();
const mouse = { x: 0, y: 0, down: false };
let itemQueued = false;
window.addEventListener('keydown', (e) => {
  audio();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.key.toLowerCase());
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') itemQueued = true;
  if (k === 'm') { G.muted = !G.muted; say(G.muted ? 'Sound off' : 'Sound on'); }
  if (k === 'p' || k === 'escape') togglePause();
  if (k === 'r' && (G.screen === 'race' || G.screen === 'countdown' || G.screen === 'paused')) startRace(G.trackIndex);
  if (['1', '2', '3'].includes(k) && G.screen === 'title') { setupRace(Number(k) - 1); say(TRACKS[G.trackIndex].name); }
  if (k === 'enter' || k === ' ') confirm();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('pointerdown', (e) => {
  audio(); mouse.x = e.clientX; mouse.y = e.clientY;
  if (e.button === 2) { itemQueued = true; return; }
  mouse.down = true;
  handleClick(e.clientX, e.clientY);
});
window.addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function confirm() {
  if (G.screen === 'title') startRace(G.trackIndex);
  else if (G.screen === 'results') nextAfterResults();
  else if (G.screen === 'paused') togglePause();
}
function togglePause() {
  if (G.screen === 'race' || G.screen === 'countdown') { G.pausedFrom = G.screen; G.screen = 'paused'; say('Paused — P to resume'); }
  else if (G.screen === 'paused') { G.screen = G.pausedFrom; say('Racing!'); }
}
function startRace(trackIndex) {
  setupRace(trackIndex);
  G.screen = 'countdown';
  say(TRACKS[trackIndex].name + ' — ' + TRACKS[trackIndex].laps + ' laps. Get ready!');
}
function nextAfterResults() {
  if (G.cupRace >= 2) { G.cup = RACERS.map(() => 0); G.cupRace = 0; G.screen = 'title'; setupRace(0); say('New cup — pick a circuit'); }
  else { G.cupRace++; startRace((G.trackIndex + 1) % TRACKS.length); }
}
const cardRects = [];
function handleClick(x, y) {
  if (G.screen === 'title') {
    for (const c of cardRects) if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
      if (G.trackIndex === c.i) startRace(c.i);
      else { setupRace(c.i); say(TRACKS[c.i].name + ' selected — click again or press Enter to race'); }
      return;
    }
    startRace(G.trackIndex);
  } else if (G.screen === 'results') nextAfterResults();
  else if (G.screen === 'paused') togglePause();
}

function playerInput() {
  let steer = 0, throttle = 0;
  if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
  if (keys.has('arrowright') || keys.has('d')) steer += 1;
  if (keys.has('arrowup') || keys.has('w')) throttle += 1;
  if (keys.has('arrowdown') || keys.has('s')) throttle -= 1;
  if (mouse.down && G.screen === 'race') {
    throttle = 1;
    steer = clamp((mouse.x - W / 2) / (W * 0.28), -1, 1);
    if (Math.abs(steer) < 0.12) steer = 0;
  }
  return { steer, throttle, drift: keys.has('shift') };
}

// ---------------------------------------------------------------- physics
function nearestIdx(k) {
  const s = G.track.samples;
  let best = k.idx, bestD = Infinity;
  for (let o = -40; o <= 90; o++) {
    const i = (k.idx + o + SAMPLES) % SAMPLES;
    const d = (s[i].x - k.x) ** 2 + (s[i].y - k.y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { idx: best, dist: Math.sqrt(bestD) };
}

function aiInput(k, dt) {
  const s = G.track.samples;
  const look = Math.round(26 + Math.abs(k.speed) * 0.055);
  const target = s[(k.idx + look) % SAMPLES];
  // Lane wanders gently and dodges slicks sitting on the racing line.
  let lane = k.lanePref + Math.sin(G.time * 0.35 + k.wobble) * 0.22;
  for (const sl of G.slicks) {
    const dx = sl.x - k.x, dy = sl.y - k.y;
    if (dx * dx + dy * dy < 240 * 240) lane += (dx * target.nx + dy * target.ny) > 0 ? -0.55 : 0.55;
  }
  const tx = target.x + target.nx * clamp(lane, -0.8, 0.8) * G.track.def.width * 0.62;
  const ty = target.y + target.ny * clamp(lane, -0.8, 0.8) * G.track.def.width * 0.62;
  const want = Math.atan2(ty - k.y, tx - k.x);
  const diff = angDiff(want, k.angle);
  // Brake for hairpins: compare heading now with the road a little further on.
  const ahead = s[(k.idx + 90) % SAMPLES];
  const bend = Math.abs(angDiff(ahead.angle, s[k.idx].angle));
  let throttle = 1;
  if (bend > 0.85 && k.speed > 430) throttle = 0.15;
  else if (bend > 0.55 && k.speed > 560) throttle = 0.45;
  if (Math.abs(diff) > 1.5) throttle = -0.4; // spun around: reverse out
  // Mild rubber-banding keeps the pack honest but beatable.
  const gap = player().total - k.total;
  k.rubber = clamp(1 + gap * 0.00045, 0.94, 1.06);
  // Rivals use items on their own clocks.
  k.itemTimer -= dt;
  if (k.item && k.itemTimer <= 0) { useItem(k); k.itemTimer = randRange(3, 8); }
  return { steer: clamp(diff * 2.4, -1, 1), throttle, drift: Math.abs(diff) > 0.55 && k.speed > 420 };
}

function rollItem(k) {
  // The further back you are, the stronger the help — classic kart fairness.
  const back = (k.place - 1) / 7;
  const table = [
    ['boost', 0.30 + back * 0.25], ['shield', 0.22], ['slick', 0.20 - back * 0.08],
    ['magnet', 0.16], ['pepper', 0.04 + back * 0.22],
  ];
  let r = rand(), sum = table.reduce((a, t) => a + t[1], 0);
  for (const [name, w] of table) { r -= w / sum; if (r <= 0) return name; }
  return 'boost';
}

function useItem(k) {
  if (!k.item || k.roulette > 0) return;
  const item = k.item; k.item = null;
  if (item === 'boost') { k.boost = Math.max(k.boost, 1.6); if (k.isPlayer) { sfx.boost(); say('Starfruit Boost!'); } }
  if (item === 'shield') { k.shield = 9; if (k.isPlayer) { sfx.shield(); say('Bubble Shield up'); } }
  if (item === 'magnet') { k.magnet = 6; if (k.isPlayer) say('Spark Magnet — sparks fly to you'); }
  if (item === 'slick') {
    G.slicks.push({ x: k.x - Math.cos(k.angle) * 46, y: k.y - Math.sin(k.angle) * 46, owner: k.i, life: 22 });
    if (k.isPlayer) say('Puddle Slick dropped');
  }
  if (item === 'pepper') {
    let hit = 0;
    for (const other of G.karts) {
      if (other === k || other.total <= k.total || other.total - k.total > 200) continue;
      if (other.shield > 0) { other.shield = 0; continue; }
      other.slow = Math.max(other.slow, 2.2); hit++;
      burst(other.x, other.y, '#ffe14d', 10, 130);
    }
    if (k.isPlayer) say(hit ? 'Thunder Pepper zapped ' + hit + ' kart' + (hit > 1 ? 's' : '') + ' ahead!' : 'Thunder Pepper fizzled — nobody in range');
    tone(1200, 0.25, 'square', 0.05, 0, -800);
  }
  burst(k.x, k.y, ITEMS[item].color, 12, 150);
}

function burst(x, y, color, n, power) {
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, v = randRange(power * 0.3, power);
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: randRange(0.3, 0.8), max: 0.8, color, r: randRange(2, 5) });
  }
}

function stepKart(k, input, dt) {
  const def = G.track.def;
  const near = nearestIdx(k);
  let delta = near.idx - k.prevIdx;
  if (delta > SAMPLES / 2) delta -= SAMPLES;
  if (delta < -SAMPLES / 2) delta += SAMPLES;
  const prevTotal = k.total;
  k.total += delta; k.prevIdx = near.idx; k.idx = near.idx;
  k.offroad = near.dist > def.width / 2;
  // Soft outer wall so nobody gets lost in the scenery.
  if (near.dist > def.width / 2 + 150) {
    const a = G.track.samples[near.idx];
    const dx = k.x - a.x, dy = k.y - a.y, d = Math.hypot(dx, dy) || 1;
    k.x = a.x + dx / d * (def.width / 2 + 150); k.y = a.y + dy / d * (def.width / 2 + 150);
    k.vx *= 0.6; k.vy *= 0.6;
  }
  const newLap = k.total < 0 ? 1 : Math.min(def.laps, Math.floor(k.total / SAMPLES) + 1);
  if (newLap > k.lap) {
    k.lap = newLap;
    if (k.isPlayer) {
      const lapTime = G.raceTime - G.lastLapAt; G.lastLapAt = G.raceTime;
      G.lapTimes.push(lapTime);
      sfx.lap();
      say(k.lap >= def.laps ? 'Final lap! Lap ' + fmtTime(lapTime) : 'Lap ' + k.lap + ' of ' + def.laps + ' — ' + fmtTime(lapTime));
    }
  }
  if (!k.finished && k.total >= def.laps * SAMPLES) {
    k.finished = true; k.finishTime = G.raceTime;
    if (k.isPlayer) finishRace();
  }
  if (prevTotal < 0 && k.total >= 0 && k.isPlayer) G.lastLapAt = G.raceTime;

  k.boost = Math.max(0, k.boost - dt); k.shield = Math.max(0, k.shield - dt);
  k.slow = Math.max(0, k.slow - dt); k.magnet = Math.max(0, k.magnet - dt);
  if (k.roulette > 0) { k.roulette -= dt; if (k.roulette <= 0 && k.isPlayer) { sfx.pickup(); say('Got: ' + ITEMS[k.item].label + ' — Space to use'); } }

  const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
  k.speed = k.vx * fx + k.vy * fy;
  if (k.spin > 0) {
    k.spin -= dt; k.angle += dt * 9;
    k.vx *= Math.pow(0.12, dt); k.vy *= Math.pow(0.12, dt);
    return;
  }
  // Steering bites harder at speed, and drifting sharpens it further.
  const speedFactor = clamp(Math.abs(k.speed) / 260, 0, 1) * (k.speed < 0 ? -1 : 1);
  k.drifting = input.drift && Math.abs(input.steer) > 0.2 && k.speed > 330;
  if (k.drifting) {
    k.drift = Math.min(1.4, k.drift + dt);
    if (rand() < 0.7) G.particles.push({ x: k.x - fx * 24, y: k.y - fy * 24, vx: -k.vx * 0.15 + randRange(-30, 30), vy: -k.vy * 0.15 + randRange(-30, 30), life: 0.55, max: 0.55, color: k.drift > 0.7 ? '#ffb340' : '#e8eef7', r: randRange(3, 7) });
  } else {
    if (k.drift > 0.7) { k.boost = Math.max(k.boost, 0.55 + k.drift * 0.4); if (k.isPlayer) { sfx.boost(); say('Drift boost!'); } }
    k.drift = 0;
  }
  k.angle += input.steer * (k.drifting ? 2.9 : 2.15) * speedFactor * dt;
  k.steerVis = lerp(k.steerVis, input.steer, dt * 10);

  let top = 640 * (k.isPlayer ? 1 : k.skill * (k.rubber || 1)) * (1 + k.sparks * 0.006);
  if (k.offroad) top *= 0.52;
  if (k.slow > 0) top *= 0.45;
  if (k.boost > 0) top = Math.max(top, 920);
  const accel = k.boost > 0 ? 760 : 470;
  if (input.throttle > 0 && k.speed < top) { k.vx += fx * accel * dt; k.vy += fy * accel * dt; }
  if (input.throttle < 0) {
    if (k.speed > 30) { k.vx -= fx * 620 * dt; k.vy -= fy * 620 * dt; }
    else if (k.speed > -190) { k.vx -= fx * 300 * dt; k.vy -= fy * 300 * dt; }
  }
  // Grip: kill sideways velocity, less of it while drifting.
  const nfx = Math.cos(k.angle), nfy = Math.sin(k.angle);
  const fwd = k.vx * nfx + k.vy * nfy;
  const side = -k.vx * nfy + k.vy * nfx;
  const grip = Math.pow(k.drifting ? 0.045 : 0.0004, dt);
  const drag = Math.pow(k.offroad ? 0.35 : 0.72, dt);
  const nf = fwd * (input.throttle === 0 ? Math.pow(0.45, dt) : drag);
  k.vx = nfx * nf - nfy * side * grip;
  k.vy = nfy * nf + nfx * side * grip;
  k.x += k.vx * dt; k.y += k.vy * dt;
  if (k.boost > 0 && rand() < 0.85) {
    G.particles.push({ x: k.x - nfx * 30, y: k.y - nfy * 30, vx: -nfx * 190 + randRange(-25, 25), vy: -nfy * 190 + randRange(-25, 25), life: 0.32, max: 0.32, color: rand() < 0.5 ? '#ffb340' : '#ff7847', r: randRange(4, 9) });
  }
  if (k.offroad && Math.abs(k.speed) > 200 && rand() < 0.5) {
    G.particles.push({ x: k.x, y: k.y, vx: randRange(-60, 60), vy: randRange(-60, 60), life: 0.5, max: 0.5, color: G.track.def.ground2, r: randRange(3, 6) });
  }
}

function updatePlaces() {
  const sorted = [...G.karts].sort((a, b) => (b.finished - a.finished) || (a.finished && b.finished ? a.finishTime - b.finishTime : b.total - a.total));
  sorted.forEach((k, i) => { k.place = i + 1; });
  return sorted;
}

function stepWorld(dt) {
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter((p) => p.life > 0);
  for (const sl of G.slicks) sl.life -= dt;
  G.slicks = G.slicks.filter((sl) => sl.life > 0);
  for (const b of G.track.boxes) if (b.timer > 0) b.timer -= dt;

  if (G.screen === 'countdown') {
    const before = Math.ceil(G.countdown - 0.6);
    G.countdown -= dt;
    const after = Math.ceil(G.countdown - 0.6);
    if (after !== before && after >= 0) sfx.beep(after === 0);
    if (G.countdown <= 0.6) { G.screen = 'race'; say('GO!'); }
    return;
  }
  if (G.screen !== 'race') return;
  G.raceTime += dt;
  music(dt);

  const p = player();
  if (itemQueued) { itemQueued = false; useItem(p); }
  for (const k of G.karts) {
    if (k.finished && !k.isPlayer) { stepKart(k, aiInput(k, dt), dt); continue; }
    stepKart(k, k.isPlayer ? playerInput() : aiInput(k, dt), dt);
  }
  // Kart-to-kart bumps: simple circle push with a speed exchange.
  for (let i = 0; i < G.karts.length; i++) for (let j = i + 1; j < G.karts.length; j++) {
    const a = G.karts[i], b = G.karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 < 52 * 52 && d2 > 0.01) {
      const d = Math.sqrt(d2), push = (52 - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        a.vx += nx * rel * 0.55; a.vy += ny * rel * 0.55;
        b.vx -= nx * rel * 0.55; b.vy -= ny * rel * 0.55;
        if ((a.isPlayer || b.isPlayer) && rel < -160) { sfx.bump(); G.shake = Math.min(7, -rel * 0.02); }
      }
    }
  }
  // Pickups.
  for (const k of G.karts) {
    for (const b of G.track.boxes) {
      if (b.timer > 0 || k.item) continue;
      if ((b.x - k.x) ** 2 + (b.y - k.y) ** 2 < 40 * 40) {
        b.timer = 6; k.item = rollItem(k); k.roulette = 0.7;
        burst(b.x, b.y, '#7fd8ff', 8, 110);
      }
    }
    for (const sp of G.track.sparks) {
      if (sp.taken) continue;
      const dx = sp.x - k.x, dy = sp.y - k.y, d2 = dx * dx + dy * dy;
      if (k.magnet > 0 && d2 < 200 * 200 && d2 > 1) { const d = Math.sqrt(d2); sp.x -= dx / d * 460 * dt; sp.y -= dy / d * 460 * dt; }
      if (d2 < 36 * 36) {
        sp.taken = true;
        if (k.sparks < 10) k.sparks++;
        if (k.isPlayer) sfx.spark();
        burst(sp.x, sp.y, '#ffe14d', 5, 80);
      }
    }
    for (const pad of G.track.pads) {
      if ((pad.x - k.x) ** 2 + (pad.y - k.y) ** 2 < 62 * 62 && k.boost < 0.5) {
        k.boost = 0.95;
        if (k.isPlayer) sfx.boost();
      }
    }
    for (const sl of G.slicks) {
      if (sl.owner === k.i && sl.life > 20.5) continue;
      if ((sl.x - k.x) ** 2 + (sl.y - k.y) ** 2 < 34 * 34 && k.spin <= 0) {
        sl.life = 0;
        if (k.shield > 0) { k.shield = 0; burst(k.x, k.y, '#7fd8ff', 14, 160); if (k.isPlayer) say('Shield saved you from a slick!'); }
        else {
          k.spin = 1.15; k.sparks = Math.max(0, k.sparks - 3);
          burst(k.x, k.y, '#e8eef7', 14, 170);
          if (k.isPlayer) { sfx.spin(); G.shake = 6; say('You spun on a puddle slick!'); }
        }
      }
    }
  }
  updatePlaces();
  if (engineGain && !G.muted) {
    engineGain.gain.value = 0.018 + Math.abs(p.speed) / 900 * 0.03;
    engineOsc.frequency.value = 70 + Math.abs(p.speed) * 0.22 + (p.boost > 0 ? 60 : 0);
  } else if (engineGain) engineGain.gain.value = 0;
}

function finishRace() {
  const sorted = updatePlaces();
  G.results = sorted.map((k) => ({ name: k.name, i: k.i, time: k.finishTime, place: k.place, points: POINTS[k.place - 1] }));
  for (const r of G.results) G.cup[r.i] += r.points;
  const p = player();
  const key = TRACKS[G.trackIndex].name;
  if (!G.best[key] || G.raceTime < G.best[key]) {
    G.best[key] = G.raceTime;
    try { localStorage.setItem('comet-cove-best', JSON.stringify(G.best)); } catch { /* private mode */ }
  }
  G.screen = 'results';
  sfx.finish();
  for (let i = 0; i < 130; i++) {
    G.confetti.push({ x: rand() * W, y: -20 - rand() * H * 0.5, vx: randRange(-40, 40), vy: randRange(90, 240), r: randRange(3, 7), rot: rand() * TAU, color: ['#ffb340', '#4fc3f7', '#ff7a9e', '#9be15d', '#ffe14d'][i % 5] });
  }
  say('Finished ' + ordinal(p.place) + ' of 8 in ' + fmtTime(G.raceTime) + ' on ' + key);
}
function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][n] || 'th'); }

// ---------------------------------------------------------------- drawing
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(x, y, w, h, alpha = 0.82) {
  ctx.fillStyle = 'rgba(13,24,48,' + alpha + ')'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; rr(x, y, w, h, 14); ctx.stroke();
}
function text(str, x, y, size, color = '#fff', align = 'left', weight = 700) {
  ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

let cam = { x: 0, y: 0, zoom: 1 };
function worldToScreen(x, y) { return [(x - cam.x) * cam.zoom + W / 2, (y - cam.y) * cam.zoom + H / 2]; }

function drawWorld() {
  const def = G.track.def, s = G.track.samples;
  ctx.fillStyle = def.ground; ctx.fillRect(0, 0, W, H);
  // Mown stripes / dune bands scrolling with the camera.
  ctx.save();
  ctx.fillStyle = def.ground2;
  const band = 190 * cam.zoom;
  const off = ((-cam.y * cam.zoom) % (band * 2) + band * 2) % (band * 2);
  for (let y = -band * 2 + off; y < H + band; y += band * 2) ctx.fillRect(0, y, W, band);
  ctx.restore();
  const inView = (x, y, m) => { const [sx, sy] = worldToScreen(x, y); return sx > -m && sx < W + m && sy > -m && sy < H + m; };

  // Scenery under the road edges.
  for (const d of G.track.deco) if (inView(d.x, d.y, 160)) drawDeco(d);

  // Road: curb, asphalt, edge lines, centre dashes.
  const path = () => {
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES; i += 3) {
      const a = s[i % SAMPLES], [sx, sy] = worldToScreen(a.x, a.y);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
  };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  path(); ctx.strokeStyle = '#e8eef7'; ctx.lineWidth = (def.width + 34) * cam.zoom; ctx.stroke();
  ctx.setLineDash([46 * cam.zoom, 46 * cam.zoom]);
  path(); ctx.strokeStyle = '#e0453a'; ctx.lineWidth = (def.width + 30) * cam.zoom; ctx.stroke();
  ctx.setLineDash([]);
  path(); ctx.strokeStyle = def.road; ctx.lineWidth = def.width * cam.zoom; ctx.stroke();
  // Asphalt speckle.
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let i = 0; i < SAMPLES; i += 9) {
    const a = s[i], lane = Math.sin(i * 12.9898) * def.width * 0.38;
    const [sx, sy] = worldToScreen(a.x + a.nx * lane, a.y + a.ny * lane);
    if (sx > -20 && sx < W + 20 && sy > -20 && sy < H + 20) { ctx.beginPath(); ctx.arc(sx, sy, 3.2 * cam.zoom, 0, TAU); ctx.fill(); }
  }
  ctx.setLineDash([34 * cam.zoom, 42 * cam.zoom]);
  path(); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5 * cam.zoom; ctx.stroke();
  ctx.setLineDash([]);

  drawStartLine();
  for (const pad of G.track.pads) if (inView(pad.x, pad.y, 160)) drawPad(pad);
  for (const sl of G.slicks) if (inView(sl.x, sl.y, 90)) drawSlick(sl);
  for (const sp of G.track.sparks) if (!sp.taken && inView(sp.x, sp.y, 70)) drawSpark(sp);
  for (const b of G.track.boxes) if (b.timer <= 0 && inView(b.x, b.y, 90)) drawBox(b);

  for (const p of G.particles) {
    const [sx, sy] = worldToScreen(p.x, p.y);
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(sx, sy, p.r * cam.zoom, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k);
}

function drawStartLine() {
  const def = G.track.def, a = G.track.samples[0];
  const rows = 2, cols = 8, cellW = def.width / cols, cellH = 26;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const lane = -def.width / 2 + cellW * (c + 0.5);
    const wx = a.x + a.nx * lane + Math.cos(a.angle) * (r - 0.5) * cellH;
    const wy = a.y + a.ny * lane + Math.sin(a.angle) * (r - 0.5) * cellH;
    const [sx, sy] = worldToScreen(wx, wy);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(a.angle); ctx.scale(cam.zoom, cam.zoom);
    ctx.fillStyle = (r + c) % 2 ? '#141a26' : '#f4f7fb';
    ctx.fillRect(-cellH / 2, -cellW / 2, cellH, cellW);
    ctx.restore();
  }
  // Start gantry: two lantern posts and a banner.
  for (const side of [-1, 1]) {
    const wx = a.x + a.nx * side * (def.width / 2 + 42), wy = a.y + a.ny * side * (def.width / 2 + 42);
    const [sx, sy] = worldToScreen(wx, wy);
    ctx.save(); ctx.translate(sx, sy); ctx.scale(cam.zoom, cam.zoom);
    ctx.fillStyle = '#20304f'; ctx.fillRect(-7, -58, 14, 78);
    ctx.fillStyle = '#ffb340'; ctx.beginPath(); ctx.arc(0, -66, 15, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(0, -66, 8, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

function drawDeco(d) {
  const [sx, sy] = worldToScreen(d.x, d.y);
  const z = cam.zoom, kind = G.track.def.deco;
  ctx.save(); ctx.translate(sx, sy); ctx.scale(z, z);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(6, d.r * 0.55, d.r * 0.95, d.r * 0.32, 0, 0, TAU); ctx.fill();
  if (kind === 'pines' || (kind === 'harbour' && d.kind < 2)) {
    const greens = kind === 'pines' ? ['#1d4d3a', '#256b4a', '#2f8560'] : ['#1f6b4a', '#2a8a5f', '#37a874'];
    ctx.fillStyle = '#5a4030'; ctx.fillRect(-4, 0, 8, d.r * 0.6);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = greens[i];
      const w = d.r * (1.05 - i * 0.26), y = -d.r * (0.15 + i * 0.55);
      ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.lineTo(0, y - d.r * 0.95); ctx.closePath(); ctx.fill();
    }
    if (kind === 'pines') { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(0, -d.r * 1.62, d.r * 0.16, 0, TAU); ctx.fill(); }
  } else if (kind === 'dunes' && d.kind < 2) {
    ctx.strokeStyle = '#3f7d4e'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, d.r * 0.6); ctx.lineTo(0, -d.r); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -d.r * 0.3); ctx.lineTo(-d.r * 0.55, -d.r * 0.3); ctx.lineTo(-d.r * 0.55, -d.r * 0.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -d.r * 0.55); ctx.lineTo(d.r * 0.55, -d.r * 0.55); ctx.lineTo(d.r * 0.55, -d.r * 1.05); ctx.stroke();
  } else if (d.kind === 2) {
    // Little harbour house / dune hut / cabin.
    ctx.fillStyle = ['#f2e3c6', '#f7c8a0', '#d7e6f5'][Math.floor(d.hue * 3)];
    ctx.fillRect(-d.r * 0.8, -d.r * 0.45, d.r * 1.6, d.r * 1.05);
    ctx.fillStyle = ['#c2503e', '#8a4b6b', '#37507a'][Math.floor(d.hue * 3)];
    ctx.beginPath(); ctx.moveTo(-d.r * 0.98, -d.r * 0.45); ctx.lineTo(d.r * 0.98, -d.r * 0.45); ctx.lineTo(0, -d.r * 1.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9a8'; ctx.fillRect(-d.r * 0.18, -d.r * 0.05, d.r * 0.36, d.r * 0.42);
  } else {
    ctx.fillStyle = kind === 'dunes' ? '#a86a3e' : '#7d8aa0';
    ctx.beginPath();
    ctx.moveTo(-d.r, d.r * 0.5); ctx.lineTo(-d.r * 0.4, -d.r * 0.55); ctx.lineTo(d.r * 0.45, -d.r * 0.8);
    ctx.lineTo(d.r, d.r * 0.35); ctx.lineTo(d.r * 0.3, d.r * 0.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.moveTo(-d.r * 0.4, -d.r * 0.55); ctx.lineTo(d.r * 0.45, -d.r * 0.8); ctx.lineTo(d.r * 0.2, -d.r * 0.1); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawPad(pad) {
  const [sx, sy] = worldToScreen(pad.x, pad.y);
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(pad.angle); ctx.scale(cam.zoom, cam.zoom);
  const pulse = 0.75 + Math.sin(G.time * 6) * 0.25;
  ctx.fillStyle = 'rgba(20,40,70,0.75)'; rr(-46, -58, 92, 116, 12); ctx.fill();
  ctx.strokeStyle = '#ffb340'; ctx.lineWidth = 4; rr(-46, -58, 92, 116, 12); ctx.stroke();
  ctx.fillStyle = 'rgba(255,179,64,' + pulse + ')';
  for (let i = 0; i < 3; i++) {
    const x = -28 + i * 26;
    ctx.beginPath(); ctx.moveTo(x, -34); ctx.lineTo(x + 20, 0); ctx.lineTo(x, 34); ctx.lineTo(x + 9, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function drawSlick(sl) {
  const [sx, sy] = worldToScreen(sl.x, sl.y);
  ctx.save(); ctx.translate(sx, sy); ctx.scale(cam.zoom, cam.zoom);
  ctx.globalAlpha = clamp(sl.life / 3, 0, 1) * 0.9;
  ctx.fillStyle = '#232c3f';
  ctx.beginPath(); ctx.ellipse(0, 0, 34, 24, 0.4, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(150,190,255,0.5)';
  ctx.beginPath(); ctx.ellipse(-9, -7, 15, 7, 0.4, 0, TAU); ctx.fill();
  ctx.restore(); ctx.globalAlpha = 1;
}
function drawSpark(sp) {
  const [sx, sy] = worldToScreen(sp.x, sp.y + Math.sin(G.time * 4 + sp.phase) * 4);
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(G.time * 2.4 + sp.phase); ctx.scale(cam.zoom, cam.zoom);
  ctx.fillStyle = '#ffe14d'; ctx.strokeStyle = '#c99700'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8, r = i % 2 ? 6 : 15;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawBox(b) {
  const bob = Math.sin(G.time * 3.4 + b.phase) * 6;
  const [sx, sy] = worldToScreen(b.x, b.y + bob);
  ctx.save(); ctx.translate(sx, sy); ctx.scale(cam.zoom, cam.zoom);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 30 - bob, 26, 9, 0, 0, TAU); ctx.fill();
  const grad = ctx.createLinearGradient(-24, -24, 24, 24);
  grad.addColorStop(0, '#aee9ff'); grad.addColorStop(0.5, '#4fc3f7'); grad.addColorStop(1, '#7b6ff0');
  ctx.fillStyle = grad; rr(-25, -25, 50, 50, 11); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.5; rr(-25, -25, 50, 50, 11); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(-25, 0); ctx.lineTo(25, 0); ctx.moveTo(0, -25); ctx.lineTo(0, 25); ctx.stroke();
  text('?', 0, 1, 34, '#ffffff', 'center', 900);
  ctx.restore();
}

function drawKart(k) {
  const [sx, sy] = worldToScreen(k.x, k.y);
  if (sx < -120 || sx > W + 120 || sy < -120 || sy > H + 120) return;
  const c = RACERS[k.i];
  ctx.save(); ctx.translate(sx, sy); ctx.scale(cam.zoom, cam.zoom);
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(4, 16, 34, 15, 0, 0, TAU); ctx.fill();
  ctx.rotate(k.angle);
  // Wheels.
  ctx.fillStyle = '#141a26';
  for (const [wx, wy] of [[17, -20], [17, 20], [-19, -21], [-19, 21]]) { rr(wx - 10, wy - 7, 20, 14, 5); ctx.fill(); }
  ctx.fillStyle = '#39445c';
  for (const [wx, wy] of [[17, -20], [17, 20], [-19, -21], [-19, 21]]) { ctx.beginPath(); ctx.arc(wx, wy, 4.5, 0, TAU); ctx.fill(); }
  // Body: nose cone, side pods, seat, spoiler.
  ctx.fillStyle = c.body;
  ctx.beginPath();
  ctx.moveTo(38, 0); ctx.quadraticCurveTo(34, -17, 14, -19); ctx.lineTo(-24, -19);
  ctx.quadraticCurveTo(-34, -19, -34, -8); ctx.lineTo(-34, 8); ctx.quadraticCurveTo(-34, 19, -24, 19);
  ctx.lineTo(14, 19); ctx.quadraticCurveTo(34, 17, 38, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = c.trim; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = c.trim;
  rr(-40, -24, 11, 48, 4); ctx.fill(); // spoiler
  rr(-16, -14, 24, 28, 7); ctx.fill(); // seat tub
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(22, 0, 13, 9, 0, 0, TAU); ctx.fill();
  text(String(k.i + 1), 22, 1, 15, c.trim, 'center', 900);
  // Driver: suit, arms to the wheel, helmet with visor.
  ctx.fillStyle = c.trim;
  ctx.beginPath(); ctx.arc(-4, 0, 12.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = c.trim; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-2, -9); ctx.lineTo(10, -7 + k.steerVis * 3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-2, 9); ctx.lineTo(10, 7 + k.steerVis * 3); ctx.stroke();
  ctx.strokeStyle = '#141a26'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(12, k.steerVis * 3, 8, 0, TAU); ctx.stroke();
  ctx.fillStyle = c.helmet;
  ctx.beginPath(); ctx.arc(-5, 0, 10.5, 0, TAU); ctx.fill();
  ctx.fillStyle = c.body;
  ctx.beginPath(); ctx.arc(-5, 0, 10.5, -0.7, 0.7); ctx.lineTo(-5, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1b2a4a';
  ctx.beginPath(); ctx.ellipse(1, 0, 5.5, 7.5, 0, 0, TAU); ctx.fill();
  if (k.shield > 0) {
    ctx.strokeStyle = 'rgba(127,216,255,0.9)'; ctx.lineWidth = 3.5;
    ctx.fillStyle = 'rgba(127,216,255,0.16)';
    ctx.beginPath(); ctx.arc(0, 0, 47 + Math.sin(G.time * 5) * 2.5, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (k.slow > 0) text('ϟ', 0, -34, 26, '#ffe14d', 'center', 900);
  ctx.restore();
  // Name plate (player always, rivals when close).
  if (k.isPlayer || cam.zoom > 0.72) {
    const label = k.isPlayer ? '▼ YOU' : k.name;
    ctx.font = '800 13px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 16;
    ctx.fillStyle = k.isPlayer ? 'rgba(255,179,64,0.92)' : 'rgba(13,24,48,0.72)';
    rr(sx - w / 2, sy - 58 * cam.zoom - 12, w, 21, 10); ctx.fill();
    text(label, sx, sy - 58 * cam.zoom - 1, 13, k.isPlayer ? '#20304f' : '#fff', 'center', 800);
  }
}

function drawMinimap(x, y, w, h) {
  const b = G.track.bounds, pad = 90;
  const scale = Math.min(w / (b.maxX - b.minX + pad * 2), h / (b.maxY - b.minY + pad * 2));
  const ox = x + w / 2 - (b.minX + b.maxX) / 2 * scale, oy = y + h / 2 - (b.minY + b.maxY) / 2 * scale;
  panel(x, y, w, h, 0.72);
  ctx.beginPath();
  G.track.samples.forEach((a, i) => {
    const sx = ox + a.x * scale, sy = oy + a.y * scale;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#3c4457'; ctx.lineWidth = 4; ctx.stroke();
  const a0 = G.track.samples[0];
  ctx.fillStyle = '#fff'; ctx.fillRect(ox + a0.x * scale - 4, oy + a0.y * scale - 4, 8, 8);
  for (const k of [...G.karts].sort((a, b2) => a.isPlayer - b2.isPlayer)) {
    ctx.fillStyle = RACERS[k.i].body;
    ctx.strokeStyle = k.isPlayer ? '#fff' : 'rgba(0,0,0,0.5)'; ctx.lineWidth = k.isPlayer ? 2.5 : 1.2;
    ctx.beginPath(); ctx.arc(ox + k.x * scale, oy + k.y * scale, k.isPlayer ? 7 : 5, 0, TAU); ctx.fill(); ctx.stroke();
  }
}

function drawHUD() {
  const p = player(), def = G.track.def;
  // Position + lap, top left.
  panel(18, 16, 218, 104);
  text(ordinal(p.place), 38, 52, 52, p.place === 1 ? '#ffe14d' : '#fff', 'left', 900);
  ctx.font = '900 52px system-ui, sans-serif'; text('of 8', 44 + ctx.measureText(ordinal(p.place)).width, 66, 19, '#bcd2f2', 'left', 700);
  text('LAP ' + p.lap + ' / ' + def.laps, 38, 98, 24, '#ffb340', 'left', 900);
  // Race clock + best, top centre.
  panel(W / 2 - 128, 16, 256, 62);
  text(fmtTime(G.raceTime), W / 2, 38, 30, '#fff', 'center', 900);
  const best = G.best[def.name];
  text(def.name + (best ? ' · best ' + fmtTime(best) : ''), W / 2, 64, 14.5, '#bcd2f2', 'center', 700);
  // Item slot, top right.
  panel(W - 178, 16, 160, 104);
  text('ITEM', W - 98, 36, 14, '#bcd2f2', 'center', 800);
  if (p.roulette > 0) {
    const names = Object.keys(ITEMS);
    const it = ITEMS[names[Math.floor(G.time * 14) % names.length]];
    text(it.icon, W - 98, 72, 44, it.color, 'center', 900);
  } else if (p.item) {
    const it = ITEMS[p.item];
    ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(W - 98, 68, 27, 0, TAU); ctx.fill();
    text(it.icon, W - 98, 69, 32, '#20304f', 'center', 900);
    text(it.label, W - 98, 106, 13.5, '#fff', 'center', 800);
  } else {
    text('—', W - 98, 70, 36, '#5f7496', 'center', 900);
    text('grab a ? box', W - 98, 104, 13.5, '#bcd2f2', 'center', 700);
  }
  // Standings, right side.
  const sorted = updatePlaces();
  panel(W - 178, 134, 160, 30 + sorted.length * 25);
  text('STANDINGS', W - 98, 152, 13.5, '#bcd2f2', 'center', 800);
  sorted.forEach((k, i) => {
    const y = 178 + i * 25;
    ctx.fillStyle = RACERS[k.i].body; ctx.beginPath(); ctx.arc(W - 156, y, 7, 0, TAU); ctx.fill();
    text((i + 1) + '. ' + k.name, W - 142, y, 15.5, k.isPlayer ? '#ffe14d' : '#fff', 'left', k.isPlayer ? 900 : 700);
    if (k.finished) text('🏁', W - 34, y, 14, '#fff', 'center');
  });
  drawMinimap(18, H - 218, 232, 200);
  // Speed + sparks, bottom right.
  panel(W - 238, H - 128, 220, 110);
  const kmh = Math.round(Math.abs(p.speed) * 0.22);
  text(String(kmh), W - 128, H - 88, 46, p.boost > 0 ? '#ffb340' : '#fff', 'center', 900);
  text('km/h', W - 128, H - 58, 15, '#bcd2f2', 'center', 700);
  text('★ × ' + p.sparks + '  sparks', W - 128, H - 34, 16, '#ffe14d', 'center', 800);
  if (p.drifting || p.drift > 0.05) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(W / 2 - 110, H - 52, 220, 13, 6); ctx.fill();
    ctx.fillStyle = p.drift > 0.7 ? '#ffb340' : '#7fd8ff';
    rr(W / 2 - 110, H - 52, 220 * clamp(p.drift / 1.1, 0, 1), 13, 6); ctx.fill();
    text(p.drift > 0.7 ? 'RELEASE FOR BOOST!' : 'DRIFTING…', W / 2, H - 70, 15, '#fff', 'center', 900);
  }
  if (G.messageT > 0 && G.message && G.screen !== 'results') {
    ctx.font = '900 27px system-ui, sans-serif';
    const w = ctx.measureText(G.message).width + 44;
    panel(W / 2 - w / 2, 96, w, 48, 0.78);
    text(G.message, W / 2, 121, 27, '#ffe9a8', 'center', 900);
  }
  if (p.offroad && G.screen === 'race') text('OFF TRACK!', W / 2, H - 104, 19, '#ff9d8a', 'center', 900);
  // Wrong-way warning.
  const roadAngle = G.track.samples[p.idx].angle;
  if (G.screen === 'race' && Math.abs(p.speed) > 120 && Math.abs(angDiff(p.angle, roadAngle)) > 2.4) {
    text('⚠ WRONG WAY ⚠', W / 2, 170, 34, '#ff6b5e', 'center', 900);
  }
}

function drawCountdown() {
  const n = Math.ceil(G.countdown - 0.6);
  const label = n > 0 ? String(n) : 'GO!';
  const frac = 1 - ((G.countdown - 0.6) % 1);
  ctx.save();
  ctx.translate(W / 2, H * 0.36);
  const scale = 1 + Math.max(0, frac - 0.75) * 1.6;
  ctx.scale(scale, scale);
  text(label, 0, 0, 128, n > 0 ? '#fff' : '#9be15d', 'center', 900);
  ctx.restore();
  // Start lights.
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = n <= 3 - i ? '#ff5147' : 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(W / 2 - 56 + i * 56, H * 0.36 + 104, 21, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 3; ctx.stroke();
  }
  text('Hold ↑ / W — release on GO for a clean start', W / 2, H * 0.36 + 152, 19, '#eaf2ff', 'center', 800);
}

function drawTitle() {
  // Dim the grid scene and lay the menu over it.
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(10,20,44,0.88)'); grad.addColorStop(0.55, 'rgba(10,20,44,0.55)'); grad.addColorStop(1, 'rgba(10,20,44,0.9)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  text('🏁 COMET COVE', W / 2, 84, 66, '#ffb340', 'center', 900);
  text('K A R T   C U P', W / 2, 142, 40, '#ffffff', 'center', 900);
  text('Eight karts · three circuits · item boxes, drift boosts and puddle slicks', W / 2, 186, 19, '#bcd2f2', 'center', 700);
  text('Cup race ' + (G.cupRace + 1) + ' of 3 — points carry across the cup', W / 2, 216, 17, '#ffe9a8', 'center', 800);
  cardRects.length = 0;
  const cw = Math.min(330, (W - 90) / 3), ch = 196, gap = 22;
  const x0 = W / 2 - (cw * 3 + gap * 2) / 2, y0 = H - ch - 118;
  TRACKS.forEach((t, i) => {
    const x = x0 + i * (cw + gap);
    cardRects.push({ x, y: y0, w: cw, h: ch, i });
    const sel = i === G.trackIndex;
    ctx.fillStyle = sel ? 'rgba(255,179,64,0.95)' : 'rgba(16,30,58,0.92)';
    rr(x, y0, cw, ch, 18); ctx.fill();
    ctx.strokeStyle = sel ? '#fff' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = sel ? 4 : 2;
    rr(x, y0, cw, ch, 18); ctx.stroke();
    // Mini circuit outline.
    const tr = i === G.trackIndex ? G.track : buildTrack(t);
    const b = tr.bounds, sc = Math.min((cw - 44) / (b.maxX - b.minX), 92 / (b.maxY - b.minY));
    const ox = x + cw / 2 - (b.minX + b.maxX) / 2 * sc, oy = y0 + 66 - (b.minY + b.maxY) / 2 * sc;
    ctx.beginPath();
    tr.samples.forEach((a, j) => { const sx = ox + a.x * sc, sy = oy + a.y * sc; if (j === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy); });
    ctx.closePath();
    ctx.strokeStyle = sel ? '#20304f' : '#ffb340'; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();
    text((i + 1) + ' · ' + t.name, x + cw / 2, y0 + 134, 23, sel ? '#20304f' : '#fff', 'center', 900);
    text(t.sub, x + cw / 2, y0 + 162, 14.5, sel ? '#4a3a14' : '#bcd2f2', 'center', 700);
    const best = G.best[t.name];
    text(best ? 'Your best: ' + fmtTime(best) : t.laps + ' laps · 8 karts', x + cw / 2, y0 + 184, 14, sel ? '#4a3a14' : '#8fb0d8', 'center', 700);
  });
  text('Click a circuit (again to race) or press Enter', W / 2, H - 82, 20, '#fff', 'center', 900);
  text('↑↓←→ / WASD drive · Shift drift · Space item · mouse hold + move steers · P pause · R restart · M mute', W / 2, H - 50, 16.5, '#bcd2f2', 'center', 700);
}

function drawResults() {
  ctx.fillStyle = 'rgba(10,20,44,0.78)'; ctx.fillRect(0, 0, W, H);
  const p = player();
  const cupDone = G.cupRace >= 2;
  text(cupDone ? '🏆 CUP FINAL' : '🏁 RACE RESULT', W / 2, 74, 50, '#ffb340', 'center', 900);
  text(TRACKS[G.trackIndex].name + ' — you finished ' + ordinal(p.place) + ' in ' + fmtTime(G.raceTime) +
    (G.lapTimes.length ? ' · laps ' + G.lapTimes.map(fmtTime).join('  ') : ''), W / 2, 118, 19, '#eaf2ff', 'center', 800);
  // Podium for the top three.
  const top3 = G.results.slice(0, 3);
  const order = [1, 0, 2], heights = [86, 128, 62], medals = ['🥈', '🥇', '🥉'];
  order.forEach((slot, pos) => {
    const r = top3[slot]; if (!r) return;
    const x = W / 2 + (pos - 1) * 190, base = 386, h = heights[pos];
    ctx.fillStyle = ['#9fb4cc', '#ffb340', '#d98a52'][pos];
    rr(x - 78, base - h, 156, h, 10); ctx.fill();
    text(medals[pos], x, base - h - 58, 44, '#fff', 'center');
    text(r.name[0], x, base - h - 107, 24, '#20304f', 'center', 900);
    ctx.fillStyle = RACERS[r.i].body; ctx.beginPath(); ctx.arc(x, base - h - 108, 24, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    text(r.name, x, base - h + 26, 21, '#20304f', 'center', 900);
    text('+' + r.points + ' pts', x, base - h + 52, 16, '#20304f', 'center', 800);
  });
  // Full table with cup points.
  const tx = W / 2 - 330, ty = 414;
  panel(tx, ty, 660, 34 + G.results.length * 31);
  text('PLACE', tx + 58, ty + 20, 14, '#bcd2f2', 'center', 800);
  text('KART', tx + 150, ty + 20, 14, '#bcd2f2', 'left', 800);
  text('TIME', tx + 400, ty + 20, 14, '#bcd2f2', 'center', 800);
  text('RACE PTS', tx + 508, ty + 20, 14, '#bcd2f2', 'center', 800);
  text('CUP PTS', tx + 600, ty + 20, 14, '#bcd2f2', 'center', 800);
  G.results.forEach((r, i) => {
    const y = ty + 52 + i * 31;
    if (r.i === 0) { ctx.fillStyle = 'rgba(255,179,64,0.22)'; rr(tx + 10, y - 14, 640, 28, 8); ctx.fill(); }
    ctx.fillStyle = RACERS[r.i].body; ctx.beginPath(); ctx.arc(tx + 116, y, 8, 0, TAU); ctx.fill();
    text(ordinal(r.place), tx + 58, y, 17, '#fff', 'center', 900);
    text(r.name, tx + 134, y, 17, r.i === 0 ? '#ffe14d' : '#fff', 'left', r.i === 0 ? 900 : 700);
    text(r.time != null ? fmtTime(r.time) : '—', tx + 400, y, 16, '#eaf2ff', 'center', 700);
    text('+' + r.points, tx + 508, y, 16, '#fff', 'center', 800);
    text(String(G.cup[r.i]), tx + 600, y, 17, '#ffe9a8', 'center', 900);
  });
  if (cupDone) {
    const champ = G.cup.indexOf(Math.max(...G.cup));
    text(champ === 0 ? '🎉 You win the Comet Cove Cup!' : RACERS[champ].name + ' wins the cup — run it back!', W / 2, ty + 34 + G.results.length * 31 + 34, 24, '#ffe14d', 'center', 900);
  }
  text(cupDone ? 'Press Enter / click for a new cup' : 'Press Enter / click for cup race ' + (G.cupRace + 2) + ': ' + TRACKS[(G.trackIndex + 1) % 3].name,
    W / 2, H - 36, 19, '#fff', 'center', 900);
  for (const c of G.confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color; ctx.fillRect(-c.r, -c.r / 2, c.r * 2, c.r);
    ctx.restore();
  }
}

function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const p = player();
  // Camera: lead the player a little, zoom out as speed rises.
  const targetZoom = clamp(Math.min(W, H) / 980, 0.62, 1.12) * (1 - clamp(Math.abs(p.speed) / 5200, 0, 0.16));
  if (G.screen === 'title') {
    const a = G.track.samples[SAMPLES - 30];
    cam.x = lerp(cam.x || a.x, a.x, 0.08); cam.y = lerp(cam.y || a.y, a.y, 0.08);
    cam.zoom = lerp(cam.zoom, targetZoom * 0.92, 0.08);
  } else {
    const lead = 0.34;
    cam.x = lerp(cam.x, p.x + p.vx * lead, 0.14);
    cam.y = lerp(cam.y, p.y + p.vy * lead, 0.14);
    cam.zoom = lerp(cam.zoom, targetZoom, 0.05);
  }
  if (G.shake > 0) { cam.x += randRange(-G.shake, G.shake); cam.y += randRange(-G.shake, G.shake); G.shake *= 0.86; if (G.shake < 0.2) G.shake = 0; }
  drawWorld();
  if (G.screen === 'title') drawTitle();
  else {
    drawHUD();
    if (G.screen === 'countdown') drawCountdown();
    if (G.screen === 'paused') {
      ctx.fillStyle = 'rgba(10,20,44,0.66)'; ctx.fillRect(0, 0, W, H);
      text('⏸ PAUSED', W / 2, H / 2 - 56, 54, '#fff', 'center', 900);
      text('P / Esc resume · R restart race · M ' + (G.muted ? 'unmute' : 'mute'), W / 2, H / 2 + 4, 20, '#bcd2f2', 'center', 800);
      text('↑↓←→ / WASD drive · Shift drift (release for boost) · Space item', W / 2, H / 2 + 42, 18, '#eaf2ff', 'center', 700);
      text('Items: ★ boost · ◎ shield · ● slick · ⌒ spark magnet · ϟ thunder pepper', W / 2, H / 2 + 76, 17, '#ffe9a8', 'center', 700);
    }
    if (G.screen === 'results') drawResults();
  }
}

// ---------------------------------------------------------------- staging
function stageShot(name) {
  setupRace(name === 'items' ? 2 : name === 'finish' ? 0 : name === 'race' ? 1 : 0);
  const p = player();
  const put = (k, frac, lane, speed) => {
    const idx = ((Math.floor(frac * SAMPLES) % SAMPLES) + SAMPLES) % SAMPLES, a = G.track.samples[idx];
    k.x = a.x + a.nx * lane * G.track.def.width * 0.62;
    k.y = a.y + a.ny * lane * G.track.def.width * 0.62;
    k.angle = a.angle; k.idx = idx; k.prevIdx = idx;
    k.total = idx + (k.lap - 1) * SAMPLES;
    k.vx = Math.cos(a.angle) * speed; k.vy = Math.sin(a.angle) * speed; k.speed = speed;
  };
  if (name === 'grid') {
    G.screen = 'countdown'; G.countdown = 2.6;
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.86;
    statusEl.textContent = 'Comet Cove grid: eight karts, countdown running, lap 1 of 3.';
  } else if (name === 'race') {
    G.screen = 'race'; G.raceTime = 74.3;
    G.karts.forEach((k, i) => { k.lap = 2; put(k, 0.335 - i * 0.006, [-0.4, 0.35, -0.1, 0.55, -0.6, 0.1, -0.3, 0.45][i], 560); });
    p.lap = 2; put(p, 0.323, -0.15, 610); p.item = 'boost'; p.sparks = 6; p.drifting = true; p.drift = 0.9;
    say('Lap 2 of 3 — drift boost ready!');
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.9;
    statusEl.textContent = 'Ember Dunes lap 2: player drifting in the pack with a Starfruit Boost.';
  } else if (name === 'items') {
    G.screen = 'race'; G.raceTime = 41.8;
    G.karts.forEach((k, i) => { k.lap = 1; put(k, 0.452 - i * 0.007, [-0.45, 0.3, 0, 0.6, -0.2, 0.5, -0.6, 0.15][i], 540); });
    p.item = 'shield'; p.shield = 8; p.sparks = 4;
    G.slicks.push({ x: p.x - Math.cos(p.angle) * 90, y: p.y - Math.sin(p.angle) * 90, owner: 3, life: 18 });
    say('Item boxes ahead — Bubble Shield up!');
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.92;
    statusEl.textContent = 'Aurora Pines: item boxes, sparks and a puddle slick on the racing line.';
  } else if (name === 'finish') {
    G.screen = 'race'; G.raceTime = 186.4; G.lapTimes = [63.2, 61.4];
    G.karts.forEach((k, i) => { k.lap = 3; put(k, 0.012 - i * 0.004, [-0.3, 0.4, -0.55, 0.15, 0.6, -0.1, 0.35, -0.45][i], 520); });
    p.total = 3 * SAMPLES + 4; p.finished = true; p.finishTime = G.raceTime;
    G.karts.forEach((k) => { if (!k.isPlayer) k.total = 3 * SAMPLES - 20 - k.i * 14; });
    G.cup = [25, 22, 18, 14, 11, 8, 5, 3];
    finishRace();
    cam.x = p.x; cam.y = p.y; cam.zoom = 0.9;
    statusEl.textContent = 'Race result: player first on Comet Cove, podium and cup points shown.';
  } else {
    G.screen = 'title'; cam.x = p.x; cam.y = p.y; cam.zoom = 0.85;
    statusEl.textContent = 'Comet Cove Kart Cup title screen.';
  }
  updatePlaces();
  let painted = 0;
  const paint = () => { draw(); if (++painted < 3) requestAnimationFrame(paint); else window.__shotReady = true; };
  requestAnimationFrame(paint);
}

// ---------------------------------------------------------------- loop
setupRace(0);
G.screen = 'title';
statusEl.textContent = 'Comet Cove Kart Cup. Press Enter or click a circuit to race.';
if (SHOT) stageShot(SHOT);
else {
  let last = performance.now(), acc = 0;
  const STEP = 1 / 60;
  const frame = (now) => {
    requestAnimationFrame(frame);
    acc += Math.min(0.25, (now - last) / 1000); last = now;
    while (acc >= STEP) {
      if (G.screen !== 'paused') {
        G.time += 0; // stepWorld advances the clock
        stepWorld(STEP);
        if (G.screen === 'results') {
          for (const c of G.confetti) { c.x += c.vx * STEP; c.y += c.vy * STEP; c.rot += STEP * 4; if (c.y > H + 24) c.y = -24; }
        }
        if (G.screen === 'title') G.time += STEP;
      }
      acc -= STEP;
    }
    draw();
  };
  requestAnimationFrame(frame);
}
