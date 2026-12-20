// Aurora Rescue — an original night-flight game in plain canvas 2D, no libraries, no network.
// You pilot a ski-plane under the aurora borealis over a snowy fjord. Eight stranded balloon
// crews have lit rescue beacons: fly through each glowing ring in order to mark their position,
// then land on the ice runway at the end of the fjord before your fuel runs out.
//
// Controls: A/D or Left/Right bank, W/S or Up/Down climb and dive (arcade: Up climbs),
// Shift/Ctrl or mouse wheel for throttle, mouse steers too, Space flares (air brake),
// P pause, R restart, M mute, Enter/click to start.

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let viewScale = 1, viewX = 0, viewY = 0;
function resize() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewX = (canvas.width - W * viewScale) / 2;
  viewY = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize); resize();

// ---------- deterministic scenery ----------
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
const STARS = Array.from({ length: 340 }, (_, i) => ({
  x: hash(i * 3 + 1), y: hash(i * 3 + 2) * 0.62, r: 0.6 + hash(i * 3 + 3) * 1.7, tw: hash(i * 7) * 6.28,
}));
const TREES = Array.from({ length: 900 }, (_, i) => ({
  z: hash(i * 5 + 1) * 15000, side: i % 2 ? 1 : -1, off: 120 + hash(i * 5 + 2) * 420, s: 0.7 + hash(i * 5 + 3) * 0.9,
}));

// ---------- course ----------
const RINGS = [
  { x: 0,    alt: 170, z: 900,  name: 'Beacon 1 — Fjord Mouth' },
  { x: -150, alt: 215, z: 1900, name: 'Beacon 2 — Pine Shelf' },
  { x: 140,  alt: 150, z: 2900, name: 'Beacon 3 — Frozen Falls' },
  { x: 60,   alt: 260, z: 3900, name: 'Beacon 4 — Aurora Gate' },
  { x: -180, alt: 180, z: 4900, name: 'Beacon 5 — Whale Bay' },
  { x: -40,  alt: 120, z: 5900, name: 'Beacon 6 — Low Cloud Gap' },
  { x: 170,  alt: 235, z: 6900, name: 'Beacon 7 — Glacier Wall' },
  { x: 0,    alt: 160, z: 7900, name: 'Beacon 8 — Last Light' },
];
const RING_R = 62;
const RUNWAY = { z0: 8800, z1: 9600, half: 55 };
const COURSE_END = 9900;

// Fjord terrain height: a winding water channel with snowy walls either side.
function channelX(z) { return Math.sin(z * 0.00055) * 130 + Math.sin(z * 0.0017) * 45; }
function terrainH(x, z) {
  if (z > RUNWAY.z0 - 500 && z < RUNWAY.z1 + 400 && Math.abs(x) < 190) return 0; // ice shelf
  const d = Math.abs(x - channelX(z));
  const wall = Math.max(0, d - 150);
  let h = wall * wall * 0.0042 + Math.max(0, d - 260) * 0.55;
  h += Math.max(0, Math.sin(z * 0.004 + x * 0.01)) * 14 * Math.min(1, d / 220);
  h += hash(Math.floor(z / 90) * 31 + Math.floor(x / 90)) * 10 * Math.min(1, d / 200);
  return Math.min(h, 330);
}

// ---------- state ----------
const SCREEN = { TITLE: 0, PLAY: 1, PAUSE: 2, WIN: 3, LOSE: 4 };
let screen = SCREEN.TITLE;
let plane, rings, score, fuel, elapsed, message, messageT, particles, shake, endReason, best = +(localStorage.getItem('aurora-rescue.best') || 0);
function reset() {
  plane = { x: 0, alt: 185, z: 0, vx: 0, vy: 0, speed: 96, throttle: 0.62, bank: 0, pitch: 0, prop: 0, landed: false };
  rings = RINGS.map(r => ({ ...r, state: 'wait' })); // wait | next | got | missed
  rings[0].state = 'next';
  score = 0; fuel = 100; elapsed = 0; message = ''; messageT = 0; particles = []; shake = 0; endReason = '';
}
reset();
function nextRing() { return rings.find(r => r.state === 'next') || null; }
function say(text) { message = text; messageT = 3.2; statusEl.textContent = text; }

// ---------- audio (WebAudio, all synthesized) ----------
let audio = null, muted = false;
function ensureAudio() {
  if (audio) { audio.ctx.resume(); return; }
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    const eng = ac.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 62;
    const eng2 = ac.createOscillator(); eng2.type = 'square'; eng2.frequency.value = 31;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const engGain = ac.createGain(); engGain.gain.value = 0;
    eng.connect(lp); eng2.connect(lp); lp.connect(engGain); engGain.connect(master);
    eng.start(); eng2.start();
    const noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const wind = ac.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
    const windGain = ac.createGain(); windGain.gain.value = 0;
    wind.connect(bp); bp.connect(windGain); windGain.connect(master); wind.start();
    audio = { ctx: ac, master, eng, eng2, engGain, windGain };
  } catch { audio = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.22, when = 0, slide = 0) {
  if (!audio || muted) return;
  const ac = audio.ctx, t = ac.currentTime + when;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(audio.master); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  ring() { tone(880, 0.35, 'sine', 0.25); tone(1318, 0.5, 'sine', 0.22, 0.09); tone(1760, 0.6, 'triangle', 0.15, 0.18); },
  miss() { tone(220, 0.4, 'triangle', 0.2, 0, -90); },
  crash() { tone(90, 0.9, 'sawtooth', 0.35, 0, -55); tone(55, 1.1, 'square', 0.25, 0.05, -25); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.55, 'triangle', 0.22, i * 0.14)); },
  warn() { tone(1175, 0.14, 'square', 0.07); },
};

// ---------- input ----------
const keys = new Set();
let mouse = { x: W / 2, y: H / 2, active: false, down: false };
addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyM') { muted = !muted; say(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'Enter' || e.code === 'Space') primaryAction();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyR' && screen !== SCREEN.TITLE) startGame();
});
addEventListener('keyup', e => keys.delete(e.code));
canvas.addEventListener('pointermove', e => {
  mouse.x = (e.clientX * devicePixelRatio - viewX) / viewScale;
  mouse.y = (e.clientY * devicePixelRatio - viewY) / viewScale;
  mouse.active = true;
});
canvas.addEventListener('pointerdown', () => { mouse.down = true; primaryAction(); });
addEventListener('pointerup', () => mouse.down = false);
addEventListener('wheel', e => { if (screen === SCREEN.PLAY) plane.throttle = clamp(plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1); }, { passive: true });
function primaryAction() {
  ensureAudio();
  if (screen === SCREEN.TITLE || screen === SCREEN.WIN || screen === SCREEN.LOSE) startGame();
  else if (screen === SCREEN.PAUSE) screen = SCREEN.PLAY;
}
function togglePause() {
  if (screen === SCREEN.PLAY) screen = SCREEN.PAUSE;
  else if (screen === SCREEN.PAUSE) screen = SCREEN.PLAY;
}
function startGame() { reset(); screen = SCREEN.PLAY; say('Follow the glowing ring — Beacon 1 ahead'); }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- simulation ----------
let warnT = 0;
function step(dt) {
  elapsed += dt;
  const p = plane;
  // steering: keyboard, or mouse position relative to centre
  let bankIn = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let pitchIn = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  if (mouse.active && bankIn === 0 && pitchIn === 0) {
    bankIn = clamp((mouse.x - W / 2) / 320, -1, 1);
    pitchIn = clamp((H * 0.52 - mouse.y) / 240, -1, 1);
    if (Math.abs(bankIn) < 0.08) bankIn = 0;
    if (Math.abs(pitchIn) < 0.08) pitchIn = 0;
  }
  if (keys.has('ShiftLeft') || keys.has('ShiftRight')) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.has('ControlLeft') || keys.has('ControlRight')) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);

  p.bank = lerp(p.bank, bankIn * 0.95, 1 - Math.exp(-dt * 4.2));
  p.pitch = lerp(p.pitch, pitchIn, 1 - Math.exp(-dt * 3.4));
  const targetSpeed = 42 + p.throttle * 128 - p.pitch * 16 - (keys.has('Space') ? 26 : 0);
  p.speed = lerp(p.speed, targetSpeed, 1 - Math.exp(-dt * 0.75));
  const stall = p.speed < 58;
  p.vx = Math.sin(p.bank) * p.speed * 0.92;
  p.vy = p.pitch * (26 + p.speed * 0.34) - (stall ? 34 : 0) + Math.sin(elapsed * 1.7) * 1.6; // gentle turbulence
  const prevZ = p.z;
  p.x = clamp(p.x + p.vx * dt, -520, 520);
  p.alt += p.vy * dt;
  p.z += p.speed * 0.94 * dt;
  p.prop += dt * (14 + p.throttle * 46);
  fuel -= dt * (0.48 + p.throttle * 0.68);
  if (messageT > 0) messageT -= dt;
  shake = Math.max(0, shake - dt * 2.4) + (stall ? dt * 0.9 : 0);
  warnT -= dt;
  if ((stall || fuel < 18) && warnT <= 0) { sfx.warn(); warnT = 1.1; }

  // exhaust / snow spray particles
  if (Math.random() < 0.75) particles.push({ x: p.x + (Math.random() - 0.5) * 6, alt: p.alt - 3, z: p.z - 8, life: 0.9, r: 2 + Math.random() * 3 });
  particles = particles.filter(pt => (pt.life -= dt) > 0);

  // ring check: crossing the ring plane
  const ring = nextRing();
  if (ring && prevZ < ring.z && p.z >= ring.z) {
    const dist = Math.hypot(p.x - ring.x, p.alt - ring.alt);
    if (dist <= RING_R) {
      ring.state = 'got';
      const centreBonus = Math.round((1 - dist / RING_R) * 500);
      score += 1000 + centreBonus;
      fuel = Math.min(100, fuel + 7);
      sfx.ring();
      burst(ring.x, ring.alt, ring.z);
      const got = rings.filter(r => r.state === 'got').length;
      say(dist < 18 ? `Dead centre! Crew ${got} of 8 marked  +${1000 + centreBonus}` : `Beacon lit — crew ${got} of 8 marked  +${1000 + centreBonus}`);
    } else {
      ring.state = 'missed'; sfx.miss(); shake = Math.min(1, shake + 0.25);
      say('Missed that beacon — the next crew is still waiting');
    }
    const nxt = rings.find(r => r.state === 'wait');
    if (nxt) nxt.state = 'next';
    else say('All beacons done — land on the ice runway ahead');
  }

  // ground / landing / fuel
  const ground = terrainH(p.x, p.z);
  const onRunway = p.z > RUNWAY.z0 && p.z < RUNWAY.z1 && Math.abs(p.x) < RUNWAY.half;
  if (p.alt <= ground + 4) {
    if (onRunway && p.speed < 92 && p.vy > -30) return land();
    if (onRunway && p.speed >= 92) return lose('Too fast — the skis dug in and flipped the plane.');
    return lose(p.z > RUNWAY.z0 ? 'You came down off the ice strip.' : 'You clipped the fjord wall.');
  }
  if (fuel <= 0) { fuel = 0; return lose('Out of fuel under a sky full of light.'); }
  if (p.z > COURSE_END) return lose('You overshot the ice runway into the dark.');
  if (p.alt > 460) { p.alt = 460; p.vy = Math.min(p.vy, 0); }
}
function burst(x, alt, z) {
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    particles.push({ x: x + Math.cos(a) * 10, alt: alt + Math.sin(a) * 10, z, life: 1.1, r: 3.5, spark: true, vx: Math.cos(a) * 46, vy: Math.sin(a) * 46 });
  }
}
function land() {
  plane.landed = true;
  const got = rings.filter(r => r.state === 'got').length;
  const gentle = Math.round(clamp(92 - plane.speed, 0, 60) * 12);
  const centred = Math.round(clamp(RUNWAY.half - Math.abs(plane.x), 0, RUNWAY.half) * 9);
  const fuelBonus = Math.round(fuel * 9);
  score += 1500 + gentle + centred + fuelBonus;
  endReason = `${got} of 8 crews marked · landing +${1500 + gentle + centred} · fuel bonus +${fuelBonus}`;
  screen = SCREEN.WIN; sfx.win();
  if (score > best) { best = score; localStorage.setItem('aurora-rescue.best', best); }
  statusEl.textContent = 'Landed safely. ' + endReason;
}
function lose(reason) {
  endReason = reason; screen = SCREEN.LOSE; sfx.crash(); shake = 1.4;
  if (score > best) { best = score; localStorage.setItem('aurora-rescue.best', best); }
  statusEl.textContent = reason;
}

// ---------- rendering ----------
const FOCAL = 760;
function cam() { return { x: plane.x * 0.72, y: plane.alt + 26, z: plane.z - 62 }; }
function project(x, y, z, c) {
  const dz = z - c.z;
  if (dz < 4) return null;
  return { x: W / 2 + (x - c.x) * FOCAL / dz, y: H * 0.46 - (y - c.y) * FOCAL / dz, s: FOCAL / dz, dz };
}
const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

function drawSky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  g.addColorStop(0, '#02040f'); g.addColorStop(0.38, '#071633'); g.addColorStop(0.68, '#0d2f52'); g.addColorStop(1, '#1a4a63');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // stars, parallaxed by lateral position
  for (const s of STARS) {
    const sx = ((s.x * W - plane.x * 0.22) % W + W) % W;
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.7 + s.tw));
    ctx.fillStyle = '#dfeaff'; ctx.beginPath(); ctx.arc(sx, s.y * H, s.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // moon with halo
  const mx = W * 0.83 - plane.x * 0.08, my = 92;
  const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 120);
  halo.addColorStop(0, 'rgba(220,235,255,0.5)'); halo.addColorStop(1, 'rgba(220,235,255,0)');
  ctx.fillStyle = halo; ctx.fillRect(mx - 130, my - 130, 260, 260);
  ctx.fillStyle = '#eef4ff'; ctx.beginPath(); ctx.arc(mx, my, 27, 0, 6.29); ctx.fill();
  ctx.fillStyle = 'rgba(170,190,220,0.55)';
  [[-8, -5, 6], [9, 7, 4.5], [3, -13, 3.5]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(mx + dx, my + dy, r, 0, 6.29); ctx.fill(); });
  drawAurora(t);
}
function drawAurora(t) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const bands = [
    { base: 74, amp: 46, col: '64,255,170', a: 0.34, len: 150, ph: 0 },
    { base: 118, amp: 58, col: '46,220,255', a: 0.24, len: 190, ph: 2.1 },
    { base: 52, amp: 34, col: '170,110,255', a: 0.20, len: 110, ph: 4.2 },
  ];
  for (const b of bands) {
    for (let layer = 0; layer < 3; layer++) {
      ctx.beginPath();
      for (let x = -40; x <= W + 40; x += 16) {
        const sway = Math.sin(x * 0.0042 + t * 0.32 + b.ph) * b.amp
          + Math.sin(x * 0.011 - t * 0.5 + b.ph * 2) * 17
          - plane.x * 0.05;
        const y = b.base + sway + layer * 15;
        x === -40 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      for (let x = W + 40; x >= -40; x -= 16) {
        const sway = Math.sin(x * 0.0042 + t * 0.32 + b.ph) * b.amp
          + Math.sin(x * 0.011 - t * 0.5 + b.ph * 2) * 17 - plane.x * 0.05;
        const rays = 0.72 + 0.28 * Math.sin(x * 0.055 + t * 1.3 + b.ph);
        ctx.lineTo(x, b.base + sway + layer * 15 + b.len * rays * (1 - layer * 0.22));
      }
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, b.base - 40, 0, b.base + b.len);
      grad.addColorStop(0, `rgba(${b.col},${b.a * (1 - layer * 0.3)})`);
      grad.addColorStop(1, `rgba(${b.col},0)`);
      ctx.fillStyle = grad; ctx.fill();
    }
  }
  ctx.restore();
}

function snowShade(h, z, x) {
  const depth = clamp(1 - (z - plane.z) / 3400, 0.25, 1);
  const lit = clamp(0.32 + h / 330, 0, 1);
  const r = Math.round(lerp(16, 196, lit) * depth + 10);
  const g = Math.round(lerp(34, 220, lit) * depth + 14);
  const b = Math.round(lerp(66, 246, lit) * depth + 22);
  return `rgb(${r},${g},${b})`;
}
function drawTerrain(c) {
  const zStart = Math.floor((plane.z - 40) / 60) * 60;
  const rows = [];
  for (let i = 0; i <= 46; i++) {
    const z = zStart + i * i * 2.1 + i * 34; // denser near, sparser far
    const pts = [];
    for (let x = -760; x <= 760; x += 76) pts.push({ x, h: terrainH(x, z), z });
    rows.push(pts);
  }
  for (let i = rows.length - 2; i >= 0; i--) {
    const near = rows[i], far = rows[i + 1];
    for (let j = 0; j < near.length - 1; j++) {
      const a = project(near[j].x, near[j].h, near[j].z, c), b = project(near[j + 1].x, near[j + 1].h, near[j + 1].z, c);
      const d = project(far[j + 1].x, far[j + 1].h, far[j + 1].z, c), e = project(far[j].x, far[j].h, far[j].z, c);
      if (!a || !b || !d || !e) continue;
      const midH = (near[j].h + near[j + 1].h) / 2, midZ = near[j].z, midX = (near[j].x + near[j + 1].x) / 2;
      const onIce = midZ > RUNWAY.z0 - 500 && midZ < RUNWAY.z1 + 400 && Math.abs(midX) < 190;
      if (midH < 3 && !onIce) { // fjord water: dark glass with aurora sheen
        const sheen = 0.5 + 0.5 * Math.sin(midZ * 0.02 + midX * 0.05);
        ctx.fillStyle = `rgb(${8 + sheen * 14},${30 + sheen * 42},${58 + sheen * 52})`;
      } else ctx.fillStyle = onIce ? '#b9d6e8' : snowShade(midH, midZ, midX);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(d.x, d.y); ctx.lineTo(e.x, e.y); ctx.closePath(); ctx.fill();
    }
  }
  // pine silhouettes on the lower slopes
  ctx.fillStyle = '#0a2432';
  for (const tr of TREES) {
    const z = tr.z + Math.floor(Math.max(0, plane.z - tr.z) / 15000) * 15000;
    if (z < plane.z + 30 || z > plane.z + 2400) continue;
    const x = channelX(z) + tr.side * tr.off, h = terrainH(x, z);
    if (h < 6 || h > 190) continue;
    const p = project(x, h, z, c); if (!p) continue;
    const s = p.s * 26 * tr.s;
    if (s < 2) continue;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - s * 1.7); ctx.lineTo(p.x - s * 0.42, p.y); ctx.lineTo(p.x + s * 0.42, p.y); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - s * 2.15); ctx.lineTo(p.x - s * 0.3, p.y - s * 0.75); ctx.lineTo(p.x + s * 0.3, p.y - s * 0.75); ctx.closePath(); ctx.fill();
  }
}

function drawRunway(c, t) {
  if (RUNWAY.z1 < plane.z - 100 || RUNWAY.z0 > plane.z + 4200) return;
  const corners = [[-RUNWAY.half, RUNWAY.z0], [RUNWAY.half, RUNWAY.z0], [RUNWAY.half, RUNWAY.z1], [-RUNWAY.half, RUNWAY.z1]]
    .map(([x, z]) => project(x, 1, z, c));
  if (corners.some(p => !p)) return;
  ctx.fillStyle = '#d7ecf7';
  ctx.beginPath(); corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(70,130,170,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  // centreline dashes + threshold bars
  ctx.fillStyle = '#ffcf4d';
  for (let z = RUNWAY.z0 + 60; z < RUNWAY.z1 - 40; z += 110) {
    const a = project(-4, 2, z, c), b = project(4, 2, z, c), d = project(4, 2, z + 55, c), e = project(-4, 2, z + 55, c);
    if (!a || !b || !d || !e) continue;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(d.x, d.y); ctx.lineTo(e.x, e.y); ctx.closePath(); ctx.fill();
  }
  // edge flare pots, blinking in sequence toward the threshold
  for (let z = RUNWAY.z0 - 260; z <= RUNWAY.z1; z += 130) {
    for (const sx of [-RUNWAY.half - 14, RUNWAY.half + 14]) {
      const p = project(sx, 3, z, c); if (!p) continue;
      const on = 0.55 + 0.45 * Math.sin(t * 4 - z * 0.02);
      const r = clamp(p.s * 7, 1.5, 9);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
      glow.addColorStop(0, `rgba(255,170,60,${0.85 * on})`); glow.addColorStop(1, 'rgba(255,140,40,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#ffe2a8'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, 6.29); ctx.fill();
    }
  }
  // windsock + hut with lit windows beside the strip
  const hut = project(RUNWAY.half + 95, 0, RUNWAY.z0 + 320, c);
  if (hut && hut.s > 0.06) {
    const s = hut.s;
    ctx.fillStyle = '#4a2f22'; ctx.fillRect(hut.x - 42 * s, hut.y - 34 * s, 84 * s, 34 * s);
    ctx.fillStyle = '#e8f2fa'; ctx.beginPath();
    ctx.moveTo(hut.x - 50 * s, hut.y - 34 * s); ctx.lineTo(hut.x, hut.y - 58 * s); ctx.lineTo(hut.x + 50 * s, hut.y - 34 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd97a';
    ctx.fillRect(hut.x - 30 * s, hut.y - 24 * s, 13 * s, 13 * s);
    ctx.fillRect(hut.x + 12 * s, hut.y - 24 * s, 13 * s, 13 * s);
  }
}

function drawBalloon(x, alt, z, c, t, hue) {
  const p = project(x, alt, z, c); if (!p || p.s < 0.05) return;
  const s = p.s, bob = Math.sin(t * 0.9 + z) * 4 * s;
  const r = 34 * s;
  const cols = hue ? ['#e84a5f', '#ffb84d', '#e84a5f'] : ['#3fa7d6', '#f4f1de', '#3fa7d6'];
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = cols[i];
    ctx.beginPath();
    ctx.ellipse(p.x + (i - 1) * r * 0.52, p.y + bob, r * 0.56, r * 1.12, 0, 0, 6.29);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(20,24,40,0.85)'; ctx.lineWidth = Math.max(1, 1.6 * s);
  ctx.beginPath();
  ctx.moveTo(p.x - r * 0.5, p.y + bob + r * 0.95); ctx.lineTo(p.x - r * 0.24, p.y + bob + r * 1.75);
  ctx.moveTo(p.x + r * 0.5, p.y + bob + r * 0.95); ctx.lineTo(p.x + r * 0.24, p.y + bob + r * 1.75);
  ctx.stroke();
  ctx.fillStyle = '#6b4423'; ctx.fillRect(p.x - r * 0.3, p.y + bob + r * 1.72, r * 0.6, r * 0.42);
  // lantern in the basket
  const lg = ctx.createRadialGradient(p.x, p.y + bob + r * 1.9, 0, p.x, p.y + bob + r * 1.9, r * 1.1);
  lg.addColorStop(0, 'rgba(255,205,110,0.9)'); lg.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(p.x, p.y + bob + r * 1.9, r * 1.1, 0, 6.29); ctx.fill();
}

function drawRings(c, t) {
  const sorted = [...rings].sort((a, b) => b.z - a.z);
  for (const ring of sorted) {
    if (ring.z < plane.z - 60 || ring.z > plane.z + 4200) continue;
    drawBalloon(ring.x + 105, ring.alt - 78, ring.z + 40, c, t, rings.indexOf(ring) % 2 === 0);
    const p = project(ring.x, ring.alt, ring.z, c); if (!p) continue;
    const r = RING_R * p.s;
    const isNext = ring.state === 'next';
    const col = ring.state === 'got' ? '120,255,170' : ring.state === 'missed' ? '255,110,110' : isNext ? '255,205,80' : '140,200,255';
    if (isNext) { // light pillar so the target reads from far away
      const grad = ctx.createLinearGradient(0, p.y - r * 3.4, 0, p.y + r * 2.6);
      grad.addColorStop(0, `rgba(${col},0)`); grad.addColorStop(0.5, `rgba(${col},0.20)`); grad.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = grad; ctx.fillRect(p.x - r * 0.16, p.y - r * 3.4, r * 0.32, r * 6);
    }
    const pulse = isNext ? 1 + Math.sin(t * 3.4) * 0.045 : 1;
    ctx.save();
    ctx.shadowColor = `rgba(${col},0.95)`; ctx.shadowBlur = isNext ? 26 : 12;
    ctx.strokeStyle = `rgba(${col},${ring.state === 'wait' ? 0.55 : 0.95})`;
    ctx.lineWidth = clamp(7 * p.s, 2, 11);
    ctx.beginPath(); ctx.arc(p.x, p.y, r * pulse, 0, 6.29); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = clamp(2.2 * p.s, 1, 3.5);
    ctx.beginPath(); ctx.arc(p.x, p.y, r * pulse, 0, 6.29); ctx.stroke();
    ctx.restore();
    // orbiting marker lights
    for (let i = 0; i < 8; i++) {
      const a = t * (isNext ? 1.6 : 0.5) + i * Math.PI / 4;
      ctx.fillStyle = `rgba(${col},0.95)`;
      ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * r * pulse, p.y + Math.sin(a) * r * pulse, clamp(4.5 * p.s, 1.4, 6), 0, 6.29); ctx.fill();
    }
    if (p.s > 0.09) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = `700 ${clamp(30 * p.s, 11, 30)}px ${FONT}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(rings.indexOf(ring) + 1), p.x, p.y);
    }
  }
  // particles (exhaust, sparks)
  for (const pt of particles) {
    if (pt.spark) { pt.x += (pt.vx || 0) * 0.016; pt.alt += (pt.vy || 0) * 0.016; }
    const p = project(pt.x, pt.alt, pt.z, c); if (!p) continue;
    ctx.globalAlpha = clamp(pt.life, 0, 1) * (pt.spark ? 0.95 : 0.35);
    ctx.fillStyle = pt.spark ? '#ffe9a8' : '#cfe4f5';
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(pt.r * p.s, 1, 7), 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPlane(t) {
  const px = W / 2 + plane.bank * 46, py = H * 0.74 - plane.pitch * 26 + Math.sin(t * 2.1) * 3;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.bank * 0.62);
  const s = 1.55;
  ctx.scale(s, s);
  // wing (behind fuselage), with aurora-lit top surface and nav lights
  const flex = Math.sin(t * 7) * 1.6 + Math.abs(plane.bank) * 5;
  const wingGrad = ctx.createLinearGradient(-150, 0, 150, 0);
  wingGrad.addColorStop(0, '#274b73'); wingGrad.addColorStop(0.5, '#7fb2d9'); wingGrad.addColorStop(1, '#274b73');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-152, 6 - flex); ctx.quadraticCurveTo(-70, -12, -16, -8);
  ctx.lineTo(16, -8); ctx.quadraticCurveTo(70, -12, 152, 6 - flex);
  ctx.quadraticCurveTo(70, 10, 16, 8); ctx.lineTo(-16, 8); ctx.quadraticCurveTo(-70, 10, -152, 6 - flex);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e84a5f'; ctx.fillRect(-152, 2 - flex, 26, 7); ctx.fillRect(126, 2 - flex, 26, 7);
  // tailplane + fin
  ctx.fillStyle = '#35618f';
  ctx.beginPath(); ctx.moveTo(-52, 52); ctx.quadraticCurveTo(0, 42, 52, 52); ctx.quadraticCurveTo(0, 62, -52, 52); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e84a5f';
  ctx.beginPath(); ctx.moveTo(-4, 58); ctx.lineTo(0, 16); ctx.lineTo(10, 58); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `800 11px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('AR', 3, 50);
  // fuselage: tapered body seen from behind-above
  const body = ctx.createLinearGradient(-26, 0, 26, 0);
  body.addColorStop(0, '#5d87ad'); body.addColorStop(0.42, '#e9f3fb'); body.addColorStop(0.62, '#b9d4ea'); body.addColorStop(1, '#4a719c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -64);
  ctx.bezierCurveTo(20, -58, 26, -30, 24, 2);
  ctx.bezierCurveTo(22, 34, 13, 56, 5, 64);
  ctx.lineTo(-5, 64);
  ctx.bezierCurveTo(-13, 56, -22, 34, -24, 2);
  ctx.bezierCurveTo(-26, -30, -20, -58, 0, -64);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e84a5f'; ctx.fillRect(-24.5, -2, 49, 8); // rescue stripe
  // canopy with warm cockpit glow and pilot silhouette
  const canopy = ctx.createRadialGradient(-4, -42, 2, 0, -36, 26);
  canopy.addColorStop(0, '#ffe6b0'); canopy.addColorStop(0.45, '#7fb6d9'); canopy.addColorStop(1, '#173a5c');
  ctx.fillStyle = canopy;
  ctx.beginPath(); ctx.ellipse(0, -36, 15, 24, 0, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = 'rgba(24,30,48,0.9)';
  ctx.beginPath(); ctx.arc(0, -40, 6.5, 0, 6.29); ctx.fill();           // helmet
  ctx.beginPath(); ctx.ellipse(0, -28, 8.5, 6, 0, 0, 6.29); ctx.fill(); // shoulders
  ctx.fillStyle = '#ffd97a'; ctx.fillRect(-7, -46, 14, 3);              // headlamp band
  // skis + struts
  ctx.strokeStyle = '#22344a'; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(-16, 16); ctx.lineTo(-30, 44); ctx.moveTo(16, 16); ctx.lineTo(30, 44);
  ctx.moveTo(-8, 40); ctx.lineTo(-30, 44); ctx.moveTo(8, 40); ctx.lineTo(30, 44);
  ctx.stroke();
  ctx.strokeStyle = '#d8e8f4'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-34, 30); ctx.lineTo(-30, 52); ctx.moveTo(34, 30); ctx.lineTo(30, 52); ctx.stroke();
  // propeller blur disc at the nose
  ctx.save(); ctx.translate(0, -66);
  ctx.fillStyle = 'rgba(220,238,255,0.16)';
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 13, 0, 0, 6.29); ctx.fill();
  ctx.rotate(Math.sin(plane.prop) * 0.12);
  ctx.fillStyle = 'rgba(240,248,255,0.5)';
  ctx.beginPath(); ctx.ellipse(0, 0, 50, 4.6, 0, 0, 6.29); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffb84d'; ctx.beginPath(); ctx.arc(0, -66, 6, 0, 6.29); ctx.fill();
  // nav lights + strobe
  const strobe = (t % 1.1) < 0.07;
  const light = (x, y, col, r) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, 6.29); ctx.fill();
  };
  light(-150, 4 - flex, 'rgba(255,60,80,0.9)', 6);
  light(150, 4 - flex, 'rgba(60,255,140,0.9)', 6);
  if (strobe) light(0, 64, 'rgba(255,255,255,0.95)', 7);
  ctx.restore();
}

// ---------- HUD ----------
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(6,18,36,0.62)';
  ctx.strokeStyle = 'rgba(140,210,255,0.4)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill(); ctx.stroke();
}
function tape(x, label, value, unit, min, max, fmt, warn) {
  panel(x, 150, 104, 330);
  ctx.fillStyle = '#9fd8ff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText(label, x + 52, 176);
  const cy = 315;
  ctx.save(); ctx.beginPath(); ctx.rect(x + 8, 190, 88, 250); ctx.clip();
  const stepV = (max - min) / 10;
  for (let v = Math.floor((value - (max - min) / 2) / stepV) * stepV; v < value + (max - min) / 2 + stepV; v += stepV) {
    const y = cy - (v - value) / (max - min) * 250;
    ctx.strokeStyle = 'rgba(190,230,255,0.55)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x + 66, y); ctx.lineTo(x + 88, y); ctx.stroke();
    ctx.fillStyle = 'rgba(220,240,255,0.85)'; ctx.font = `600 14px ${FONT}`; ctx.textAlign = 'right';
    ctx.fillText(fmt(v), x + 60, y + 5);
  }
  ctx.restore();
  ctx.fillStyle = warn ? '#ff5d6c' : '#ffd97a';
  ctx.beginPath(); ctx.moveTo(x + 92, cy - 9); ctx.lineTo(x + 104, cy); ctx.lineTo(x + 92, cy + 9); ctx.closePath(); ctx.fill();
  panel(x + 12, 448, 80, 30);
  ctx.fillStyle = warn ? '#ff8b96' : '#ffffff'; ctx.font = `800 19px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText(`${fmt(value)}${unit}`, x + 52, 470);
}
function drawHUD(t) {
  const heading = ((Math.round(plane.bank * 38) % 360) + 360) % 360;
  // compass strip
  panel(W / 2 - 230, 16, 460, 46);
  ctx.save(); ctx.beginPath(); ctx.rect(W / 2 - 222, 20, 444, 38); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((heading + d) % 360 + 360) % 360, x = W / 2 + d * 3.1;
    ctx.strokeStyle = 'rgba(190,230,255,0.7)'; ctx.lineWidth = deg % 45 === 0 ? 2.4 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, 24); ctx.lineTo(x, deg % 45 === 0 ? 38 : 32); ctx.stroke();
  }
  for (const [degS, name] of Object.entries(names)) {
    const delta = ((+degS - heading + 540) % 360) - 180;
    if (Math.abs(delta) > 70) continue;
    ctx.fillStyle = +degS === 0 ? '#ffd97a' : '#dff2ff'; ctx.font = `800 16px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(name, W / 2 + delta * 3.1, 55);
  }
  ctx.restore();
  ctx.fillStyle = '#ffd97a';
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, 14); ctx.lineTo(W / 2 + 8, 14); ctx.lineTo(W / 2, 26); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillText(`${String(heading).padStart(3, '0')}°`, W / 2, 78);

  tape(18, 'SPEED kt', plane.speed, '', 40, 180, v => String(Math.round(v)), plane.speed < 58);
  tape(W - 122, 'ALT ft', plane.alt * 10, '', 0, 4500, v => String(Math.max(0, Math.round(v / 100) * 100)), plane.alt - terrainH(plane.x, plane.z) < 45);

  // score / beacons / fuel / throttle, bottom-left cluster
  panel(18, H - 118, 300, 100);
  const got = rings.filter(r => r.state === 'got').length;
  ctx.textAlign = 'left'; ctx.fillStyle = '#9fd8ff'; ctx.font = `700 13px ${FONT}`;
  ctx.fillText('SCORE', 36, H - 92);
  ctx.fillStyle = '#fff'; ctx.font = `800 30px ${FONT}`;
  ctx.fillText(score.toLocaleString('en-US'), 36, H - 62);
  ctx.font = `700 14px ${FONT}`; ctx.fillStyle = '#cfe9ff';
  ctx.fillText(`Crews marked  ${got} / 8`, 36, H - 36);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = rings[i].state === 'got' ? '#5dff9d' : rings[i].state === 'missed' ? '#ff5d6c' : rings[i].state === 'next' ? '#ffd97a' : 'rgba(160,200,240,0.35)';
    ctx.beginPath(); ctx.arc(196 + i * 15, H - 41, 5.5, 0, 6.29); ctx.fill();
  }
  panel(W - 318, H - 118, 300, 100);
  ctx.fillStyle = '#9fd8ff'; ctx.font = `700 13px ${FONT}`; ctx.fillText('FUEL', W - 300, H - 92);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.roundRect(W - 300, H - 84, 262, 16, 8); ctx.fill();
  ctx.fillStyle = fuel < 18 ? (Math.sin(t * 8) > 0 ? '#ff5d6c' : '#ffb3ba') : fuel < 40 ? '#ffb84d' : '#5dff9d';
  ctx.beginPath(); ctx.roundRect(W - 300, H - 84, 262 * clamp(fuel / 100, 0, 1), 16, 8); ctx.fill();
  ctx.fillStyle = '#9fd8ff'; ctx.fillText('THROTTLE  (Shift / Ctrl / wheel)', W - 300, H - 44);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.roundRect(W - 300, H - 36, 262, 13, 7); ctx.fill();
  ctx.fillStyle = '#6fd3ff'; ctx.beginPath(); ctx.roundRect(W - 300, H - 36, 262 * plane.throttle, 13, 7); ctx.fill();

  // objective banner + guidance arrow to next ring / runway
  const target = nextRing() || { x: 0, alt: 30, z: RUNWAY.z0 + 200, name: 'Ice runway — land slow, under 92 kt' };
  panel(W / 2 - 270, 88, 540, 40);
  ctx.fillStyle = '#ffe9a8'; ctx.font = `700 17px ${FONT}`; ctx.textAlign = 'center';
  const dist = Math.max(0, Math.round(target.z - plane.z));
  ctx.fillText(`${target.name}   ·   ${dist} m`, W / 2, 114);
  const c = cam(), tp = project(target.x, target.alt, target.z, c);
  if (tp) {
    const ax = clamp(tp.x, 170, W - 170), ay = clamp(tp.y, 150, H - 170);
    if (ax !== tp.x || ay !== tp.y || dist > 900) {
      const ang = Math.atan2(tp.y - ay, tp.x - ax);
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
      ctx.fillStyle = '#ffd97a'; ctx.shadowColor = 'rgba(255,200,80,0.9)'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-12, -11); ctx.lineTo(-5, 0); ctx.lineTo(-12, 11); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  // artificial horizon mini-gauge above the plane
  ctx.save(); ctx.translate(W / 2, H * 0.40); ctx.rotate(-plane.bank * 0.8);
  ctx.strokeStyle = 'rgba(160,230,255,0.75)'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-88, 0); ctx.lineTo(-30, 0); ctx.moveTo(30, 0); ctx.lineTo(88, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-52, 16); ctx.lineTo(-24, 16); ctx.moveTo(24, 16); ctx.lineTo(52, 16); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#ffd97a';
  ctx.beginPath(); ctx.arc(W / 2, H * 0.40, 4, 0, 6.29); ctx.fill();

  if (messageT > 0 && message) {
    ctx.globalAlpha = clamp(messageT, 0, 1);
    panel(W / 2 - 330, H - 176, 660, 44);
    ctx.fillStyle = '#ffffff'; ctx.font = `700 19px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(message, W / 2, H - 147);
    ctx.globalAlpha = 1;
  }
  if (plane.speed < 58 && screen === SCREEN.PLAY) {
    ctx.fillStyle = Math.sin(t * 9) > 0 ? '#ff5d6c' : '#ffd97a';
    ctx.font = `900 30px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText('STALL — nose down / add throttle', W / 2, 168);
  }
  // minimap: course strip, top-right under altitude tape is busy; put top-left
  panel(18, 16, 196, 118);
  ctx.fillStyle = '#9fd8ff'; ctx.font = `700 12px ${FONT}`; ctx.textAlign = 'left';
  ctx.fillText('FJORD COURSE', 30, 38);
  ctx.strokeStyle = 'rgba(140,210,255,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let z = 0; z <= COURSE_END; z += 300) {
    const mx2 = 116 + channelX(z) * 0.11, my2 = 122 - (z / COURSE_END) * 72;
    z === 0 ? ctx.moveTo(mx2, my2) : ctx.lineTo(mx2, my2);
  }
  ctx.stroke();
  for (const r of rings) {
    ctx.fillStyle = r.state === 'got' ? '#5dff9d' : r.state === 'missed' ? '#ff5d6c' : r.state === 'next' ? '#ffd97a' : '#8fc7ee';
    ctx.beginPath(); ctx.arc(116 + r.x * 0.11, 122 - (r.z / COURSE_END) * 72, r.state === 'next' ? 5 : 3.6, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#d7ecf7'; ctx.fillRect(104, 122 - (RUNWAY.z0 / COURSE_END) * 72 - 3, 24, 6);
  ctx.fillStyle = '#fff';
  const pxm = 116 + plane.x * 0.11, pym = 122 - clamp(plane.z / COURSE_END, 0, 1) * 72;
  ctx.beginPath(); ctx.moveTo(pxm, pym - 7); ctx.lineTo(pxm - 5, pym + 5); ctx.lineTo(pxm + 5, pym + 5); ctx.closePath(); ctx.fill();
}

// ---------- screens ----------
function bigTitle(lines, sub, foot, t) {
  ctx.fillStyle = 'rgba(3,10,26,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.save();
  ctx.shadowColor = 'rgba(64,255,190,0.75)'; ctx.shadowBlur = 34;
  ctx.fillStyle = '#ffffff'; ctx.font = `900 92px ${FONT}`;
  ctx.fillText(lines[0], W / 2, 196);
  ctx.shadowColor = 'rgba(90,190,255,0.8)';
  ctx.fillStyle = '#aee6ff'; ctx.font = `900 92px ${FONT}`;
  ctx.fillText(lines[1], W / 2, 292);
  ctx.restore();
  ctx.fillStyle = '#ffe9a8'; ctx.font = `600 23px ${FONT}`;
  ctx.fillText(sub, W / 2, 348);
  panel(W / 2 - 430, 386, 860, 168);
  ctx.fillStyle = '#e6f4ff'; ctx.font = `600 20px ${FONT}`;
  foot.forEach((line, i) => ctx.fillText(line, W / 2, 426 + i * 34));
  if (Math.sin(t * 2.6) > -0.35) {
    ctx.fillStyle = '#5dff9d'; ctx.font = `800 27px ${FONT}`;
    ctx.fillText('Press ENTER or click to fly', W / 2, 618);
  }
  if (best > 0) { ctx.fillStyle = '#9fd8ff'; ctx.font = `700 18px ${FONT}`; ctx.fillText(`Best score  ${best.toLocaleString('en-US')}`, W / 2, 656); }
}
function draw(t) {
  ctx.setTransform(viewScale, 0, 0, viewScale, viewX, viewY);
  if (shake > 0.02) ctx.translate((Math.random() - 0.5) * shake * 14, (Math.random() - 0.5) * shake * 10);
  drawSky(t);
  const c = cam();
  drawTerrain(c);
  drawRunway(c, t);
  drawRings(c, t);
  drawPlane(t);
  if (screen === SCREEN.TITLE) {
    drawHUD(t);
    bigTitle(['AURORA', 'RESCUE'], 'Eight balloon crews are stranded under the northern lights.',
      ['Fly through each glowing beacon ring in order to mark a crew,',
       'then land on the ice runway — slow, centred, before the fuel runs out.',
       'A/D or mouse bank · W/S climb & dive · Shift/Ctrl throttle · Space flare · P pause'], t);
  } else if (screen === SCREEN.WIN) {
    drawHUD(t);
    bigTitle(['SAFE', 'LANDING'], endReason,
      [`Final score  ${score.toLocaleString('en-US')}      Time  ${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`,
       rings.filter(r => r.state === 'got').length === 8 ? 'Every crew marked. The rescue boats sail at dawn.' : 'The marked crews will be picked up at dawn.',
       'Press ENTER or click to fly again'], t);
  } else if (screen === SCREEN.LOSE) {
    drawHUD(t);
    bigTitle(['DOWN IN', 'THE SNOW'], endReason,
      [`Score  ${score.toLocaleString('en-US')}      Crews marked  ${rings.filter(r => r.state === 'got').length} / 8`,
       'The aurora keeps watch. Another plane will try at first light.',
       'Press ENTER or click to try again'], t);
  } else {
    drawHUD(t);
    if (screen === SCREEN.PAUSE) {
      ctx.fillStyle = 'rgba(3,10,26,0.55)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff'; ctx.font = `900 64px ${FONT}`; ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2 - 10);
      ctx.font = `600 22px ${FONT}`; ctx.fillStyle = '#cfe9ff';
      ctx.fillText('P or click to resume · R to restart · M sound on/off', W / 2, H / 2 + 42);
    }
  }
}

// ---------- screenshot staging (?shot=start|play|ring|land) ----------
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  reset();
  if (shot === 'play') {
    screen = SCREEN.PLAY; score = 2400; fuel = 82; elapsed = 74;
    rings[0].state = 'got'; rings[1].state = 'got'; rings[2].state = 'next';
    Object.assign(plane, { x: 40, alt: 175, z: 2280, speed: 118, throttle: 0.72, bank: 0.34, pitch: 0.12 });
    say('Beacon lit — crew 2 of 8 marked  +1350');
  } else if (shot === 'ring') {
    screen = SCREEN.PLAY; score = 5900; fuel = 64; elapsed = 168;
    rings.forEach((r, i) => r.state = i < 4 ? 'got' : i === 4 ? 'next' : 'wait');
    Object.assign(plane, { x: -120, alt: 196, z: 4380, speed: 126, throttle: 0.78, bank: -0.42, pitch: 0.2 });
    say('Whale Bay crew ahead — line up the ring');
  } else if (shot === 'land') {
    screen = SCREEN.PLAY; score = 11200; fuel = 38; elapsed = 292;
    rings.forEach(r => r.state = 'got');
    Object.assign(plane, { x: 14, alt: 62, z: 8120, speed: 84, throttle: 0.34, bank: 0.1, pitch: -0.18 });
    say('All beacons done — land on the ice runway ahead');
  } else {
    screen = SCREEN.TITLE;
    Object.assign(plane, { x: -30, alt: 190, z: 420, speed: 104, throttle: 0.64, bank: 0.22, pitch: 0.08 });
  }
  draw(7.3);
  document.title = 'shot-ready';
} else {
  let last = performance.now(), acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (screen === SCREEN.PLAY) {
      acc += dt;
      while (acc >= 1 / 60) { step(1 / 60); acc -= 1 / 60; if (screen !== SCREEN.PLAY) break; }
    } else if (screen === SCREEN.TITLE) {
      plane.z += dt * 55; plane.bank = Math.sin(now * 0.0004) * 0.3; plane.prop += dt * 30;
      if (plane.z > 2600) plane.z = 200;
    }
    if (audio) {
      const on = screen === SCREEN.PLAY && !muted;
      audio.engGain.gain.value = on ? 0.028 + plane.throttle * 0.05 : 0;
      audio.windGain.gain.value = on ? clamp(plane.speed / 170, 0, 1) * 0.055 : 0;
      audio.eng.frequency.value = 48 + plane.throttle * 58;
      audio.eng2.frequency.value = 24 + plane.throttle * 29;
    }
    draw(now / 1000);
  }
  requestAnimationFrame(frame);
}
