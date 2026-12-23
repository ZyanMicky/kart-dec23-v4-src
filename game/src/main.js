// Emberlight Grand Prix — pseudo-3D kart racer, canvas only, fully offline.
// 8 karts · 4 cup tracks · 6 items · 3-tier drift boost · ramps, boost pads, shortcuts.
import { makeRng, SEG_LEN, ROAD_W, LAPS, RACERS, ITEMS, rollItem, driftTier,
  DRIFT_BOOST_TIME, DRIFT_COLORS, TRACKS, buildTrack, trackOutline, rankKarts,
  lapOf, stepKart } from './logic.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize); resize();

const qs = new URLSearchParams(location.search);
const SHOT = qs.get('shot') || '';
const SEED = parseInt(qs.get('seed') || '7', 10);
const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW = 170, FOG_D = 5.2;
const MAX_SPEED = SEG_LEN * 48;
const PLAYER_Z = CAM_H * CAM_DEPTH;

let trackIndex = 0, track = null, outline = [];
let karts = [], rockets = [], particles = [], confetti = [];
let position = 0, playerX = 0, skyOff = 0, hillOff = 0;
let state = 'countdown', countT = 3.6, raceT = 0, banner = '', bannerT = 0;
let item = null, driftCharge = 0, drifting = false, driftDir = 0, muted = false;
let paused = false, finishedAt = 0, cupPoints = RACERS.map(() => 0), shotT = 0, camBack = 0;
const keys = {};
const rng = makeRng(SEED * 977 + 13);

function findSeg(z) {
  const n = track.segments.length;
  return track.segments[Math.floor(z / SEG_LEN) % n];
}
function pctRemaining(n, total) { return (n % total) / total; }
function increase(start, inc, max) {
  let r = start + inc;
  while (r >= max) r -= max;
  while (r < 0) r += max;
  return r;
}
function overlap(x1, w1, x2, w2, pct = 1) {
  const h1 = w1 * pct / 2, h2 = w2 * pct / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
}

function newRace(ti) {
  trackIndex = ti % TRACKS.length;
  track = buildTrack(trackIndex, makeRng(SEED * 31 + trackIndex * 101));
  outline = trackOutline(track.segments);
  rockets = []; particles = []; confetti = [];
  position = 0; playerX = 0.28; skyOff = 0; hillOff = 0;
  raceT = 0; countT = 3.6; state = 'countdown'; item = null;
  driftCharge = 0; drifting = false; finishedAt = 0;
  karts = RACERS.map((r, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    const gridZ = (3 - row) * SEG_LEN * 3.4 + SEG_LEN * 6;
    return {
      id: i, ...r, isPlayer: i === 0,
      x: col === 0 ? -0.42 : 0.42, z: gridZ, progress: gridZ,
      speed: 0, boost: 0, star: 0, shield: 0, spin: 0, offroad: false,
      wobble: rng() * 6.28, itemT: 4 + rng() * 7, finished: false,
    };
  });
  // Player starts 5th on the grid so the pack is visible ahead.
  const order = [1, 2, 3, 4, 0, 5, 6, 7];
  order.forEach((kartId, slot) => {
    const k = karts[kartId], row = Math.floor(slot / 2), col = slot % 2;
    k.z = (3 - row) * SEG_LEN * 3.4 + SEG_LEN * 6;
    k.progress = k.z; k.x = col === 0 ? -0.42 : 0.42;
  });
  position = increase(karts[0].z - PLAYER_Z, 0, track.length);
  playerX = karts[0].x;
  say(`${track.def.name}. ${LAPS} laps. Arrow keys or WASD to drive, Shift to drift, Space for item.`);
}
function say(t) { if (statusEl) statusEl.textContent = t; }
function showBanner(t, dur = 2.2) { banner = t; bannerT = dur; }

// ---------- audio: tiny WebAudio synth, no assets ----------
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC || muted) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineGain = AC.createGain();
    engineOsc.type = 'sawtooth'; engineGain.gain.value = 0;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    engineOsc.connect(f).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.06, slide = 0) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  count: (go) => beep(go ? 880 : 440, go ? 0.4 : 0.15, 'square', 0.08),
  pickup: () => { beep(660, 0.09); setTimeout(() => beep(990, 0.12), 70); },
  boost: () => beep(220, 0.45, 'sawtooth', 0.07, 700),
  rocket: () => beep(900, 0.5, 'sawtooth', 0.05, -650),
  hit: () => beep(160, 0.3, 'square', 0.09, -90),
  lap: () => { beep(587, 0.12); setTimeout(() => beep(880, 0.2), 110); },
  finish: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.28, 'triangle', 0.09), i * 140)),
};

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  audio();
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space') useItem();
  if (e.code === 'KeyM') { muted = !muted; showBanner(muted ? 'SOUND OFF' : 'SOUND ON', 1); }
  if (e.code === 'KeyP' || e.code === 'Escape') paused = !paused;
  if (e.code === 'KeyR') newRace(trackIndex);
  if (e.code === 'Enter' && state === 'finished') newRace(trackIndex + 1);
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
let mouseSteer = 0, mouseDown = false;
cv.addEventListener('pointermove', (e) => { mouseSteer = (e.clientX / W - 0.5) * 2; });
cv.addEventListener('pointerdown', () => { audio(); mouseDown = true; });
window.addEventListener('pointerup', () => { mouseDown = false; });
cv.addEventListener('dblclick', () => useItem());

function useItem() {
  if (!item || state !== 'race') return;
  const p = karts[0], it = item; item = null;
  if (it.kind === 'boost') { p.boost = Math.max(p.boost, 1.6); sfx.boost(); }
  if (it.kind === 'star') { p.star = 6; p.boost = Math.max(p.boost, 2); sfx.boost(); }
  if (it.kind === 'shield') { p.shield = 9; beep(520, 0.2, 'sine', 0.08, 300); }
  if (it.kind === 'rocket') {
    rockets.push({ z: p.progress + SEG_LEN * 2, x: p.x, speed: MAX_SPEED * 1.55, from: 0, t: 0 });
    sfx.rocket();
  }
  if (it.kind === 'peel') { findSeg(p.progress - SEG_LEN).peels.push({ offset: p.x }); beep(300, 0.15, 'sine', 0.06, -120); }
  if (it.kind === 'storm') {
    for (const k of karts) if (!k.isPlayer && k.progress > p.progress && k.shield <= 0) k.spin = Math.max(k.spin, 1.1);
    showBanner('🕊️ GULL STORM!', 1.4); beep(1200, 0.4, 'sine', 0.06, -700);
  }
  say(`${it.name} used.`);
}

// ---------- update ----------
function update(dt) {
  if (paused) return;
  shotT += dt;
  if (bannerT > 0) bannerT -= dt;
  const player = karts[0];
  const playerSeg = findSeg(position + PLAYER_Z);
  const speedPct = player.speed / MAX_SPEED;
  const startPosition = position;

  if (state === 'countdown') {
    const before = Math.ceil(countT);
    countT -= dt;
    if (Math.ceil(countT) !== before && countT > 0) sfx.count(false);
    if (countT <= 0) { state = 'race'; showBanner('GO!', 1.1); sfx.count(true); }
  }

  const racing = state === 'race' || state === 'finished';
  const up = keys.ArrowUp || keys.KeyW || mouseDown;
  const down = keys.ArrowDown || keys.KeyS;
  const left = keys.ArrowLeft || keys.KeyA || mouseSteer < -0.45;
  const right = keys.ArrowRight || keys.KeyD || mouseSteer > 0.45;
  const driftKey = keys.ShiftLeft || keys.ShiftRight || keys.KeyX;

  if (racing && !player.finished) {
    const wasDrifting = drifting;
    if (driftKey && (left || right) && speedPct > 0.35 && player.spin <= 0) {
      if (!drifting) { drifting = true; driftDir = left ? -1 : 1; driftCharge = 0; }
      driftCharge = Math.min(1, driftCharge + dt / 1.9);
    } else if (drifting) {
      const tier = driftTier(driftCharge);
      if (tier > 0) { player.boost = Math.max(player.boost, DRIFT_BOOST_TIME[tier]); sfx.boost(); }
      drifting = false; driftCharge = 0;
    }
    void wasDrifting;
    player.x = playerX; player.offroad = Math.abs(playerX) > 1.05;
    stepKart(player, { up, down, left, right, drift: drifting }, dt, MAX_SPEED);
    playerX = player.x;
    // Centrifugal push on curves + drift slide.
    playerX -= dt * speedPct * playerSeg.curve * 0.31 * (drifting ? 0.45 : 1);
    if (drifting) playerX += driftDir * dt * 0.55;
    playerX = Math.max(-2.6, Math.min(2.6, playerX));
    player.x = playerX;
    player.z = increase(position + PLAYER_Z, 0, track.length);
    player.progress += player.speed * dt;
    if (player.boost > 0 && rng() < 0.85) spawnFlame(player);
    if (drifting) spawnDriftFx(player);
  }

  if (racing) {
    raceT += dt;
    // AI karts: follow the racing line, rubber-band gently, use items.
    const ranked = rankKarts(karts);
    for (const k of karts) {
      if (k.isPlayer || k.finished) continue;
      const seg = findSeg(k.progress);
      const gap = k.progress - player.progress;
      let target = MAX_SPEED * k.skill * (1 - Math.min(0.32, Math.abs(seg.curve) * 0.045));
      if (gap < -SEG_LEN * 90) target *= 1.07;
      if (gap > SEG_LEN * 90) target *= 0.94;
      if (k.boost > 0) target *= 1.35;
      if (k.spin > 0) target = MAX_SPEED * 0.15;
      k.speed += Math.sign(target - k.speed) * Math.min(Math.abs(target - k.speed), MAX_SPEED * dt * 0.5);
      k.progress += k.speed * dt;
      k.z = increase(k.progress, 0, track.length);
      const lineX = Math.max(-0.75, Math.min(0.75, -seg.curve * 0.14)) + Math.sin(raceT * 0.7 + k.wobble) * 0.22;
      k.x += Math.max(-dt * 1.4, Math.min(dt * 1.4, lineX - k.x));
      if (k.boost > 0) k.boost -= dt;
      if (k.shield > 0) k.shield -= dt;
      if (k.spin > 0) k.spin -= dt;
      if (k.star > 0) k.star -= dt;
      k.itemT -= dt;
      if (k.itemT <= 0) {
        k.itemT = 6 + rng() * 9;
        const pos = ranked.indexOf(k) + 1;
        const it = rollItem(rng, pos);
        if (it.kind === 'boost' || it.kind === 'star') k.boost = 1.4;
        else if (it.kind === 'shield') k.shield = 8;
        else if (it.kind === 'rocket' && gap < 0 && gap > -SEG_LEN * 120)
          rockets.push({ z: k.progress + SEG_LEN * 2, x: k.x, speed: MAX_SPEED * 1.5, from: k.id, t: 0 });
        else if (it.kind === 'peel') findSeg(k.progress - SEG_LEN).peels.push({ offset: k.x });
      }
      // Peel / collision checks for AI.
      const segNow = findSeg(k.progress);
      for (const peel of segNow.peels) {
        if (overlap(k.x, 0.5, peel.offset, 0.35) && k.shield <= 0 && k.star <= 0 && k.spin <= 0) {
          k.spin = 1.2; peel.dead = true;
        }
      }
    }
    // Player pickups, pads, peels, bumps.
    for (const box of playerSeg.boxes) {
      if (!box.taken && overlap(playerX, 0.55, box.offset, 0.5) && !item) {
        box.taken = true; box.respawn = 6;
        item = rollItem(rng, ranked.indexOf(player) + 1);
        sfx.pickup(); showBanner(`${item.icon} ${item.name}`, 1.2);
      }
    }
    if (playerSeg.boostPad !== undefined && overlap(playerX, 0.6, playerSeg.boostPad, 0.7) && player.speed > MAX_SPEED * 0.3) {
      if (player.boost < 0.9) { player.boost = 0.9; sfx.boost(); }
    }
    if (playerSeg.ramp !== undefined && overlap(playerX, 0.7, playerSeg.ramp, 0.8) && speedPct > 0.55) {
      player.boost = Math.max(player.boost, 1.3); showBanner('🛫 SHORTCUT RAMP!', 1.2); sfx.boost();
    }
    for (const peel of playerSeg.peels) {
      if (!peel.dead && overlap(playerX, 0.5, peel.offset, 0.35) && player.shield <= 0 && player.star <= 0 && player.spin <= 0) {
        player.spin = 1.2; peel.dead = true; sfx.hit(); showBanner('🍌 SPUN OUT!', 1.2);
      }
    }
    for (const k of karts) {
      if (k.isPlayer) continue;
      const dz = k.progress - player.progress;
      if (Math.abs(dz) < SEG_LEN * 1.1 && overlap(playerX, 0.62, k.x, 0.62)) {
        if (player.star > 0 && k.shield <= 0) { k.spin = Math.max(k.spin, 1.4); sfx.hit(); }
        else if (dz > 0) { player.speed = Math.min(player.speed, k.speed * 0.92); playerX += (playerX < k.x ? -1 : 1) * dt * 2.2; }
      }
    }
    // Rockets home toward the nearest kart ahead of the shooter.
    for (const r of rockets) {
      r.t += dt; r.z += r.speed * dt;
      const target = rankKarts(karts).filter((k) => k.id !== r.from && k.progress > r.z - SEG_LEN)
        .sort((a, b) => a.progress - b.progress)[0];
      if (target) r.x += Math.max(-dt * 2.4, Math.min(dt * 2.4, target.x - r.x));
      if (target && Math.abs(target.progress - r.z) < SEG_LEN * 1.2 && overlap(r.x, 0.5, target.x, 0.6)) {
        r.dead = true;
        if (target.shield > 0) { target.shield = 0; showBanner('🫧 SHIELD BLOCKED IT!', 1.2); }
        else if (target.star <= 0) {
          target.spin = 1.5; sfx.hit();
          if (target.isPlayer) showBanner('🏮 HIT BY A LANTERN ROCKET!', 1.4);
          else if (r.from === 0) showBanner(`🏮 DIRECT HIT ON ${target.name}!`, 1.4);
        }
        burst(target.x, target.progress, '#ffb36b', 22);
      }
      if (r.t > 7) r.dead = true;
    }
    rockets = rockets.filter((r) => !r.dead);
    // Finish + lap banners.
    const prevLap = lapOf(player.progress - player.speed * dt, track.length);
    const nowLap = lapOf(player.progress, track.length);
    if (nowLap > prevLap && nowLap <= LAPS) {
      showBanner(nowLap === LAPS ? '🏁 FINAL LAP!' : `LAP ${nowLap} / ${LAPS}`, 1.8); sfx.lap();
    }
    for (const k of karts) {
      if (!k.finished && k.progress >= track.length * LAPS + SEG_LEN * 8) {
        k.finished = true;
        if (k.isPlayer) {
          state = 'finished'; finishedAt = raceT;
          const pos = rankKarts(karts).indexOf(player) + 1;
          showBanner(pos === 1 ? '🏆 1st PLACE!' : `FINISHED ${pos}${['st','nd','rd'][pos-1] || 'th'}`, 6);
          sfx.finish(); spawnConfetti(240);
          say(`Finished in position ${pos}. Press Enter for the next cup race.`);
        }
      }
    }
  }

  // Item boxes respawn; particles + confetti integrate.
  for (const seg of track.segments) for (const b of seg.boxes) {
    if (b.taken) { b.respawn -= dt; if (b.respawn <= 0) b.taken = false; }
  }
  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
  particles = particles.filter((p) => p.t < p.life);
  for (const c of confetti) { c.t += dt; c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 260 * dt; c.rot += c.vr * dt; }
  confetti = confetti.filter((c) => c.y < H + 40 && c.t < 7);

  position = increase(position, dt * player.speed, track.length);
  skyOff = increase(skyOff, 0.0016 * playerSeg.curve * (position - startPosition) / SEG_LEN, 1);
  hillOff = increase(hillOff, 0.004 * playerSeg.curve * (position - startPosition) / SEG_LEN, 1);
  if (engineOsc && !muted) {
    engineOsc.frequency.value = 55 + speedPct * 165 + (player.boost > 0 ? 40 : 0);
    engineGain.gain.value = racing ? 0.012 + speedPct * 0.02 : 0;
  }
}

function spawnFlame(k) {
  particles.push({ kind: 'flame', x: k.x + (rng() - 0.5) * 0.3, y: 0.12, z: k.progress - SEG_LEN * 0.4,
    vx: (rng() - 0.5) * 0.6, vy: 0.4 + rng(), vz: -SEG_LEN * 2.2, t: 0, life: 0.4, color: rng() < 0.5 ? '#ff9a2e' : '#ffd93b' });
}
function spawnDriftFx(k) {
  const tier = driftTier(driftCharge);
  particles.push({ kind: 'smoke', x: k.x + (rng() - 0.5) * 0.7, y: 0.1, z: k.progress - SEG_LEN * 0.3,
    vx: (rng() - 0.5) * 1.6, vy: 0.8 + rng() * 1.2, vz: -SEG_LEN * 1.4, t: 0, life: 0.7, color: 'rgba(240,240,245,0.75)' });
  if (tier > 0) particles.push({ kind: 'spark', x: k.x + (rng() - 0.5) * 0.8, y: 0.08, z: k.progress - SEG_LEN * 0.3,
    vx: (rng() - 0.5) * 3.4, vy: 1 + rng() * 2, vz: -SEG_LEN * 1.8, t: 0, life: 0.45, color: DRIFT_COLORS[tier] });
}
function burst(x, z, color, n) {
  for (let i = 0; i < n; i++) particles.push({ kind: 'spark', x, y: 0.4, z,
    vx: (rng() - 0.5) * 4, vy: rng() * 3, vz: (rng() - 0.5) * SEG_LEN * 3, t: 0, life: 0.6, color });
}
function spawnConfetti(n) {
  const colors = ['#ff5d8f', '#ffcf3f', '#37c8ff', '#8dff57', '#b78bff', '#ff8a3d'];
  for (let i = 0; i < n; i++) confetti.push({
    x: rng() * W, y: -30 - rng() * H * 0.5, vx: (rng() - 0.5) * 90, vy: 60 + rng() * 160,
    rot: rng() * 6.28, vr: (rng() - 0.5) * 9, t: 0, color: colors[i % colors.length],
    w: 6 + rng() * 7, h: 4 + rng() * 5,
  });
}

// ---------- projection ----------
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rr(x, y, w, h, r, fill) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
}
function text(str, x, y, size, color, align = 'center', weight = 800) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", Verdana, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,8,30,0.55)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

// ---------- scenery sprites (all drawn, no assets) ----------
function drawSprite(kind, x, y, scale, flip) {
  const u = scale * ROAD_W * W / 2 * 0.4; // sprite unit: 0.4 x half-road width in px
  if (u < 2) return;
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
  const t = shotT;
  if (kind === 'palm') {
    ctx.strokeStyle = '#7a4a26'; ctx.lineWidth = Math.max(1, u * 0.09); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(u * 0.12, -u * 0.8, u * 0.34, -u * 1.45); ctx.stroke();
    ctx.strokeStyle = '#1e9e6a'; ctx.lineWidth = Math.max(1, u * 0.07);
    for (let i = 0; i < 7; i++) {
      const a = -0.3 - i * 0.42;
      ctx.beginPath(); ctx.moveTo(u * 0.34, -u * 1.45);
      ctx.quadraticCurveTo(u * 0.34 + Math.cos(a) * u * 0.55, -u * 1.45 + Math.sin(a) * u * 0.5 - u * 0.18,
        u * 0.34 + Math.cos(a) * u * 0.95, -u * 1.45 + Math.sin(a) * u * 0.55 + u * 0.34);
      ctx.stroke();
    }
    ctx.fillStyle = '#8a5a2b';
    for (const dx of [0.24, 0.42]) { ctx.beginPath(); ctx.arc(u * dx, -u * 1.38, u * 0.09, 0, 7); ctx.fill(); }
  } else if (kind === 'pine') {
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(-u * 0.05, -u * 0.3, u * 0.1, u * 0.3);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#14532d', '#1a6b3c', '#22854c'][i];
      const w = u * (0.85 - i * 0.2), top = -u * (0.75 + i * 0.5);
      ctx.beginPath(); ctx.moveTo(-w / 2, top + u * 0.75); ctx.lineTo(w / 2, top + u * 0.75); ctx.lineTo(0, top); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.moveTo(-w * 0.18, top + u * 0.27); ctx.lineTo(w * 0.18, top + u * 0.27); ctx.lineTo(0, top); ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'lamp' || kind === 'lantern') {
    ctx.strokeStyle = '#2c3040'; ctx.lineWidth = Math.max(1, u * 0.05);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -u * 1.5); ctx.quadraticCurveTo(0, -u * 1.62, u * 0.3, -u * 1.62); ctx.stroke();
    const glow = ctx.createRadialGradient(u * 0.34, -u * 1.52, 0, u * 0.34, -u * 1.52, u * 0.42);
    glow.addColorStop(0, 'rgba(255,214,120,0.95)'); glow.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(u * 0.34, -u * 1.52, u * 0.42, 0, 7); ctx.fill();
    ctx.fillStyle = kind === 'lantern' ? '#ff5d5d' : '#ffe9a8';
    ctx.beginPath(); ctx.ellipse(u * 0.34, -u * 1.5, u * 0.11, u * 0.15, 0, 0, 7); ctx.fill();
    if (kind === 'lantern') { ctx.fillStyle = '#ffd93b'; ctx.fillRect(u * 0.3, -u * 1.32, u * 0.08, u * 0.14); }
  } else if (kind === 'flag') {
    ctx.strokeStyle = '#e8e4da'; ctx.lineWidth = Math.max(1, u * 0.035);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -u * 1.7); ctx.stroke();
    const cols = ['#ff5d8f', '#ffcf3f', '#37c8ff', '#8dff57'];
    const c = cols[Math.floor(Math.abs(x)) % 4];
    const wave = Math.sin(t * 6 + x * 0.01) * u * 0.06;
    ctx.fillStyle = c; ctx.beginPath();
    ctx.moveTo(0, -u * 1.7); ctx.quadraticCurveTo(u * 0.34, -u * 1.66 + wave, u * 0.62, -u * 1.52 + wave);
    ctx.quadraticCurveTo(u * 0.32, -u * 1.44, 0, -u * 1.38); ctx.closePath(); ctx.fill();
  } else if (kind === 'crate') {
    for (const [dx, dy, s] of [[-0.3, 0, 0.62], [0.32, 0, 0.5], [0, -0.58, 0.55]]) {
      ctx.fillStyle = '#a06a35'; ctx.fillRect(u * (dx - s / 2), u * (dy - s), u * s, u * s);
      ctx.strokeStyle = '#6e451e'; ctx.lineWidth = Math.max(1, u * 0.04);
      ctx.strokeRect(u * (dx - s / 2), u * (dy - s), u * s, u * s);
      ctx.beginPath(); ctx.moveTo(u * (dx - s / 2), u * (dy - s)); ctx.lineTo(u * (dx + s / 2), u * dy);
      ctx.moveTo(u * (dx + s / 2), u * (dy - s)); ctx.lineTo(u * (dx - s / 2), u * dy); ctx.stroke();
    }
  } else if (kind === 'rock') {
    ctx.fillStyle = '#7d8494'; ctx.beginPath();
    ctx.moveTo(-u * 0.55, 0); ctx.lineTo(-u * 0.34, -u * 0.62); ctx.lineTo(u * 0.08, -u * 0.92);
    ctx.lineTo(u * 0.5, -u * 0.5); ctx.lineTo(u * 0.58, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#98a0b0'; ctx.beginPath();
    ctx.moveTo(-u * 0.34, -u * 0.62); ctx.lineTo(u * 0.08, -u * 0.92); ctx.lineTo(u * 0.2, -u * 0.3); ctx.lineTo(-u * 0.1, 0); ctx.lineTo(-u * 0.4, 0); ctx.closePath(); ctx.fill();
  } else if (kind === 'house') {
    ctx.fillStyle = '#f2e3ce'; ctx.fillRect(-u * 0.62, -u * 1.05, u * 1.24, u * 1.05);
    ctx.fillStyle = '#b8452e'; ctx.beginPath();
    ctx.moveTo(-u * 0.78, -u * 1.05); ctx.lineTo(u * 0.78, -u * 1.05); ctx.lineTo(u * 0.42, -u * 1.5); ctx.lineTo(-u * 0.42, -u * 1.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    for (const dx of [-0.38, 0.05, 0.4]) ctx.fillRect(u * dx, -u * 0.82, u * 0.2, u * 0.28);
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(-u * 0.11, -u * 0.52, u * 0.22, u * 0.52);
  } else if (kind === 'boat') {
    ctx.fillStyle = '#e63b2e'; ctx.beginPath();
    ctx.moveTo(-u * 0.85, -u * 0.12); ctx.lineTo(u * 0.85, -u * 0.12); ctx.lineTo(u * 0.55, u * 0.14); ctx.lineTo(-u * 0.55, u * 0.14); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#5a3a22'; ctx.lineWidth = Math.max(1, u * 0.05);
    ctx.beginPath(); ctx.moveTo(0, -u * 0.12); ctx.lineTo(0, -u * 1.55); ctx.stroke();
    ctx.fillStyle = '#fff6e0'; ctx.beginPath();
    ctx.moveTo(u * 0.05, -u * 1.5); ctx.quadraticCurveTo(u * 0.72, -u * 0.9, u * 0.06, -u * 0.24); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd93b'; ctx.beginPath();
    ctx.moveTo(-u * 0.05, -u * 1.38); ctx.quadraticCurveTo(-u * 0.55, -u * 0.9, -u * 0.06, -u * 0.24); ctx.closePath(); ctx.fill();
  } else if (kind === 'banner') {
    ctx.strokeStyle = '#3a3f52'; ctx.lineWidth = Math.max(1, u * 0.05);
    ctx.beginPath(); ctx.moveTo(-u * 0.4, 0); ctx.lineTo(-u * 0.4, -u * 1.9); ctx.moveTo(u * 0.4, 0); ctx.lineTo(u * 0.4, -u * 1.9); ctx.stroke();
    const cols = ['#ff5d8f', '#37c8ff', '#ffcf3f', '#8dff57'];
    ctx.fillStyle = cols[Math.floor(Math.abs(x * 0.7)) % 4];
    ctx.fillRect(-u * 0.4, -u * 1.9, u * 0.8, u * 1.15);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.arc(0, -u * 1.5, u * 0.21, 0, 7); ctx.fill();
    ctx.fillStyle = '#22263a'; text('GP', 0, -u * 1.5, Math.max(6, u * 0.26), '#22263a');
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(-u * 0.3, -u * 1.12, u * 0.6, u * 0.09);
    ctx.fillRect(-u * 0.3, -u * 0.95, u * 0.6, u * 0.09);
  } else if (kind === 'grandstand') {
    const w = u * 3.4, h = u * 1.9;
    ctx.fillStyle = '#39415e'; ctx.fillRect(-w / 2, -h, w, h);
    const cols = ['#ff5d8f', '#ffcf3f', '#37c8ff', '#8dff57', '#f2f2f2', '#ff8a3d', '#b78bff'];
    for (let row = 0; row < 5; row++) for (let i = 0; i < 26; i++) {
      const bob = Math.sin(t * 5 + i * 1.7 + row) * u * 0.02;
      ctx.fillStyle = cols[(i * 3 + row * 5) % cols.length];
      ctx.beginPath(); ctx.arc(-w / 2 + (i + 0.5) * w / 26, -h + u * 0.34 + row * u * 0.3 + bob, u * 0.085, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#e63b2e'; ctx.beginPath();
    ctx.moveTo(-w / 2 - u * 0.2, -h); ctx.lineTo(w / 2 + u * 0.2, -h); ctx.lineTo(w / 2 - u * 0.3, -h - u * 0.42); ctx.lineTo(-w / 2 + u * 0.3, -h - u * 0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff6e0'; ctx.fillRect(-w / 2, -u * 0.22, w, u * 0.22);
    text('EMBERLIGHT GP', 0, -u * 0.11, Math.max(6, u * 0.17), '#b8452e');
  } else if (kind === 'bunting') {
    const cols = ['#ff5d8f', '#ffcf3f', '#37c8ff', '#8dff57', '#ff8a3d'];
    for (const lift of [0, 0.55]) {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = Math.max(1, u * 0.02);
      ctx.beginPath(); ctx.moveTo(-u * 2.5, -u * (2.5 + lift));
      ctx.quadraticCurveTo(0, -u * (1.85 + lift), u * 2.5, -u * (2.5 + lift)); ctx.stroke();
      for (let i = 0; i < 15; i++) {
        const tt = (i + 0.5) / 15;
        const bx = -u * 2.5 + tt * u * 5;
        const by = -u * (2.5 + lift) + Math.sin(tt * Math.PI) * u * 0.62;
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath(); ctx.moveTo(bx - u * 0.11, by); ctx.lineTo(bx + u * 0.11, by); ctx.lineTo(bx, by + u * 0.26); ctx.closePath(); ctx.fill();
      }
    }
  } else if (kind === 'arch' || kind === 'gantry') {
    const w = u * 2.95, top = -u * (kind === 'gantry' ? 2.5 : 2.15);
    for (const s of [-1, 1]) {
      ctx.fillStyle = kind === 'gantry' ? '#22263a' : '#7a4a26';
      ctx.fillRect(s * w - u * 0.13, top, u * 0.26, -top);
      ctx.fillStyle = '#ffcf3f'; ctx.fillRect(s * w - u * 0.13, top + u * 0.5, u * 0.26, u * 0.16);
      ctx.fillRect(s * w - u * 0.13, top + u * 1.1, u * 0.26, u * 0.16);
    }
    const grad = ctx.createLinearGradient(-w, 0, w, 0);
    grad.addColorStop(0, '#e63b2e'); grad.addColorStop(0.5, '#ff8a3d'); grad.addColorStop(1, '#e63b2e');
    ctx.fillStyle = grad; ctx.fillRect(-w - u * 0.13, top, w * 2 + u * 0.26, u * 0.62);
    ctx.fillStyle = '#22263a';
    for (let i = 0; i < 16; i++) if (i % 2 === 0) ctx.fillRect(-w + i * w * 2 / 16, top, w * 2 / 16, u * 0.13);
    for (let i = 0; i < 16; i++) if (i % 2 === 1) ctx.fillRect(-w + i * w * 2 / 16, top + u * 0.49, w * 2 / 16, u * 0.13);
    text(kind === 'gantry' ? '🏁 EMBERLIGHT GRAND PRIX 🏁' : 'EMBERLIGHT GP', 0, top + u * 0.31, Math.max(7, u * 0.3), '#fff6e0');
    if (kind === 'gantry') {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = state === 'countdown' && i < 5 - Math.ceil(countT) ? '#ff3b57' : (state === 'race' ? '#37e08b' : '#3a3f52');
        ctx.beginPath(); ctx.arc((i - 2) * u * 0.34, top + u * 0.86, u * 0.11, 0, 7); ctx.fill();
      }
    }
  }
  ctx.restore();
}

// ---------- kart drawing (rear view, detailed) ----------
function drawKart(k, x, y, w, opts = {}) {
  const h = w * 0.78, t = shotT;
  const lean = opts.lean || 0, spinA = k.spin > 0 ? Math.sin(t * 22) * 0.5 : 0;
  ctx.save(); ctx.translate(x, y); ctx.rotate(lean + spinA);
  // shadow
  ctx.fillStyle = 'rgba(8,6,24,0.42)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.02, w * 0.56, h * 0.13, 0, 0, 7); ctx.fill();
  // boost flames
  if (k.boost > 0 || opts.flame) {
    for (const s of [-1, 1]) {
      const fl = w * (0.34 + Math.sin(t * 40 + s) * 0.1);
      const g = ctx.createLinearGradient(0, -h * 0.16, 0, -h * 0.16 + fl);
      g.addColorStop(0, '#fff3b8'); g.addColorStop(0.4, '#ff9a2e'); g.addColorStop(1, 'rgba(255,59,87,0)');
      ctx.fillStyle = g; ctx.beginPath();
      ctx.moveTo(s * w * 0.17 - w * 0.07, -h * 0.16); ctx.lineTo(s * w * 0.17 + w * 0.07, -h * 0.16);
      ctx.lineTo(s * w * 0.17, -h * 0.16 + fl); ctx.closePath(); ctx.fill();
    }
  }
  // rear wheels
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#181a24';
    ctx.beginPath(); ctx.roundRect(s * w * 0.5 - w * 0.13, -h * 0.52, w * 0.26, h * 0.52, w * 0.07); ctx.fill();
    ctx.fillStyle = '#2c3040';
    ctx.beginPath(); ctx.roundRect(s * w * 0.5 - w * 0.09, -h * 0.48, w * 0.18, h * 0.44, w * 0.05); ctx.fill();
    ctx.fillStyle = '#c8ccd8'; ctx.beginPath(); ctx.arc(s * w * 0.5, -h * 0.26, w * 0.075, 0, 7); ctx.fill();
    ctx.fillStyle = k.trim; ctx.beginPath(); ctx.arc(s * w * 0.5, -h * 0.26, w * 0.04, 0, 7); ctx.fill();
    // front wheels peeking out
    ctx.fillStyle = '#181a24';
    ctx.beginPath(); ctx.roundRect(s * w * 0.42 - w * 0.08, -h * 0.72, w * 0.16, h * 0.3, w * 0.05); ctx.fill();
  }
  // body
  const bg = ctx.createLinearGradient(0, -h, 0, 0);
  bg.addColorStop(0, k.color); bg.addColorStop(0.55, k.color); bg.addColorStop(1, k.trim);
  ctx.fillStyle = bg; ctx.beginPath();
  ctx.moveTo(-w * 0.42, -h * 0.08); ctx.lineTo(-w * 0.38, -h * 0.52);
  ctx.quadraticCurveTo(-w * 0.36, -h * 0.72, -w * 0.2, -h * 0.74);
  ctx.lineTo(w * 0.2, -h * 0.74); ctx.quadraticCurveTo(w * 0.36, -h * 0.72, w * 0.38, -h * 0.52);
  ctx.lineTo(w * 0.42, -h * 0.08); ctx.quadraticCurveTo(0, h * 0.04, -w * 0.42, -h * 0.08);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.ellipse(-w * 0.18, -h * 0.58, w * 0.15, h * 0.09, -0.5, 0, 7); ctx.fill();
  // seat + driver torso
  ctx.fillStyle = '#22263a'; ctx.beginPath(); ctx.roundRect(-w * 0.24, -h * 0.92, w * 0.48, h * 0.34, w * 0.08); ctx.fill();
  ctx.fillStyle = k.trim; ctx.beginPath(); ctx.roundRect(-w * 0.2, -h * 0.98, w * 0.4, h * 0.3, w * 0.09); ctx.fill();
  // arms to wheel
  ctx.strokeStyle = k.trim; ctx.lineWidth = w * 0.09; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * w * 0.18, -h * 0.88); ctx.lineTo(s * w * 0.3, -h * 0.68); ctx.stroke();
  }
  // helmet
  const hg = ctx.createRadialGradient(-w * 0.07, -h * 1.18, w * 0.03, 0, -h * 1.08, w * 0.24);
  hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.35, k.helmet); hg.addColorStop(1, k.trim);
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, -h * 1.08, w * 0.21, 0, 7); ctx.fill();
  ctx.fillStyle = k.color; ctx.beginPath();
  ctx.ellipse(0, -h * 1.14, w * 0.07, h * 0.17, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(20,24,40,0.85)';
  ctx.beginPath(); ctx.roundRect(-w * 0.15, -h * 1.06, w * 0.3, h * 0.09, w * 0.04); ctx.fill();
  // spoiler
  ctx.fillStyle = '#22263a';
  ctx.fillRect(-w * 0.3, -h * 0.62, w * 0.07, h * 0.2); ctx.fillRect(w * 0.23, -h * 0.62, w * 0.07, h * 0.2);
  const sg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  sg.addColorStop(0, k.trim); sg.addColorStop(0.5, k.color); sg.addColorStop(1, k.trim);
  ctx.fillStyle = sg; ctx.beginPath(); ctx.roundRect(-w * 0.52, -h * 0.78, w * 1.04, h * 0.15, w * 0.05); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  text(String(k.id + 1), 0, -h * 0.7, Math.max(7, w * 0.13), '#22263a');
  // exhausts + number roundel + tail lights
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9aa0b0'; ctx.beginPath(); ctx.arc(s * w * 0.17, -h * 0.16, w * 0.055, 0, 7); ctx.fill();
    ctx.fillStyle = '#22263a'; ctx.beginPath(); ctx.arc(s * w * 0.17, -h * 0.16, w * 0.032, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff3b57'; ctx.beginPath(); ctx.roundRect(s * w * 0.33 - w * 0.06, -h * 0.34, w * 0.12, h * 0.07, w * 0.03); ctx.fill();
  }
  ctx.fillStyle = '#fff6e0'; ctx.beginPath(); ctx.arc(0, -h * 0.34, w * 0.11, 0, 7); ctx.fill();
  text(String(k.id + 1), 0, -h * 0.34, Math.max(7, w * 0.15), '#22263a');
  // shield bubble / star aura
  if (k.shield > 0) {
    const g = ctx.createRadialGradient(0, -h * 0.6, w * 0.1, 0, -h * 0.6, w * 0.78);
    g.addColorStop(0, 'rgba(120,220,255,0.05)'); g.addColorStop(0.8, 'rgba(80,200,255,0.18)'); g.addColorStop(1, 'rgba(160,235,255,0.65)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -h * 0.6, w * 0.78, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(200,245,255,0.9)'; ctx.lineWidth = Math.max(1.5, w * 0.02);
    ctx.beginPath(); ctx.arc(0, -h * 0.6, w * 0.78, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  }
  if (k.star > 0) {
    ctx.fillStyle = 'rgba(255,233,94,0.22)';
    ctx.beginPath(); ctx.arc(0, -h * 0.6, w * 0.6 + Math.sin(t * 10) * w * 0.04, 0, 7); ctx.fill();
  }
  ctx.restore();
  if (!k.isPlayer && w > 46) {
    const pw2 = Math.min(w * 0.68, 92); rr(x - pw2 / 2, y - h * 1.52, pw2, Math.max(13, Math.min(22, w * 0.2)), 6, 'rgba(12,10,34,0.62)');
    text(k.name, x, y - h * 1.52 + Math.max(13, Math.min(22, w * 0.2)) / 2, Math.max(9, Math.min(15, w * 0.15)), '#ffffff');
  }
}

function drawItemBox(x, y, w) {
  const t = shotT, bob = Math.sin(t * 3.4 + x * 0.01) * w * 0.1;
  const s = w * (0.9 + Math.sin(t * 5 + x) * 0.06);
  ctx.save(); ctx.translate(x, y - s * 0.9 + bob);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 1.5);
  glow.addColorStop(0, 'rgba(255,220,110,0.55)'); glow.addColorStop(1, 'rgba(255,180,60,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, s * 1.5, 0, 7); ctx.fill();
  ctx.rotate(Math.sin(t * 2.2 + x * 0.02) * 0.16);
  const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
  g.addColorStop(0, '#8ef2ff'); g.addColorStop(0.5, '#37c8ff'); g.addColorStop(1, '#7a5eff');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, s * 0.18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = Math.max(1.5, s * 0.06);
  ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, s * 0.18); ctx.stroke();
  text('?', 0, s * 0.02, s * 0.72, '#ffffff');
  ctx.restore();
}
function drawPeel(x, y, w) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(8,6,24,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, w * 0.13, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#ffd93b'; ctx.lineWidth = Math.max(2, w * 0.2); ctx.lineCap = 'round';
  for (const a of [-0.9, -0.3, 0.35, 0.95]) {
    ctx.beginPath(); ctx.moveTo(0, -w * 0.12);
    ctx.quadraticCurveTo(Math.sin(a) * w * 0.5, -w * 0.55, Math.sin(a) * w * 0.72, -w * 0.18);
    ctx.stroke();
  }
  ctx.restore();
}
function drawRocket(x, y, w) {
  ctx.save(); ctx.translate(x, y + Math.sin(shotT * 9) * w * 0.06);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 1.6);
  glow.addColorStop(0, 'rgba(255,170,80,0.6)'); glow.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, w * 1.6, 0, 7); ctx.fill();
  // trail
  const tg = ctx.createLinearGradient(0, w * 0.4, 0, w * 2.1);
  tg.addColorStop(0, 'rgba(255,200,110,0.95)'); tg.addColorStop(1, 'rgba(255,90,60,0)');
  ctx.fillStyle = tg; ctx.beginPath();
  ctx.moveTo(-w * 0.24, w * 0.4); ctx.lineTo(w * 0.24, w * 0.4); ctx.lineTo(0, w * 2.1); ctx.closePath(); ctx.fill();
  // lantern body
  const g = ctx.createRadialGradient(-w * 0.2, -w * 0.3, w * 0.1, 0, 0, w * 0.85);
  g.addColorStop(0, '#fff0c8'); g.addColorStop(0.45, '#ff9a3d'); g.addColorStop(1, '#e63b2e');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.62, w * 0.78, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(140,40,20,0.55)'; ctx.lineWidth = Math.max(1, w * 0.05);
  for (const f of [-0.4, 0, 0.4]) {
    ctx.beginPath(); ctx.ellipse(w * f, 0, w * 0.3, w * 0.78, 0, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = '#7a2a12'; ctx.fillRect(-w * 0.3, -w * 0.92, w * 0.6, w * 0.16);
  ctx.fillRect(-w * 0.3, w * 0.76, w * 0.6, w * 0.16);
  text('🏮', 0, 0, w * 0.7, '#ffffff');
  ctx.restore();
}

// ---------- background layers ----------
function drawSky() {
  const def = track.def, horizon = H * 0.52;
  const g = ctx.createLinearGradient(0, 0, 0, horizon * 1.15);
  g.addColorStop(0, def.sky[0]); g.addColorStop(0.45, def.sky[1]);
  g.addColorStop(0.78, def.sky[2]); g.addColorStop(1, def.sky[3]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun + glow
  const sunX = W * (0.68 - skyOff * 0.24), sunY = horizon - H * 0.17, sunR = H * 0.085;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 4.4);
  glow.addColorStop(0, 'rgba(255,236,180,0.85)'); glow.addColorStop(0.35, 'rgba(255,170,90,0.35)');
  glow.addColorStop(1, 'rgba(255,140,80,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - sunR * 4.4, sunY - sunR * 4.4, sunR * 8.8, sunR * 8.8);
  ctx.fillStyle = def.sun; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(sunX - sunR * 0.25, sunY - sunR * 0.3, sunR * 0.55, 0, 7); ctx.fill();
  if (def.scenery === 'aurora') {
    for (let b = 0; b < 3; b++) {
      ctx.fillStyle = `rgba(${63 + b * 30},216,176,${0.16 - b * 0.04})`;
      ctx.beginPath(); ctx.moveTo(0, H * (0.1 + b * 0.07));
      for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H * (0.1 + b * 0.07) + Math.sin(x * 0.004 + shotT * 0.4 + b * 2) * H * 0.045);
      for (let x = W; x >= 0; x -= 40) ctx.lineTo(x, H * (0.2 + b * 0.07) + Math.sin(x * 0.004 + shotT * 0.4 + b * 2) * H * 0.045);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const sr = makeRng(42);
    for (let i = 0; i < 90; i++) ctx.fillRect(sr() * W, sr() * horizon * 0.75, 2, 2);
  }
  // clouds (two parallax layers, tinted by the sunset)
  const cloudLayer = (off, yBase, scale, alpha, tint) => {
    ctx.fillStyle = tint;
    for (let i = 0; i < 7; i++) {
      const cx = ((i * 0.19 + off) % 1.25 - 0.12) * W;
      const cy = yBase + Math.sin(i * 2.7) * H * 0.03;
      const s = scale * (0.8 + (i % 3) * 0.3);
      ctx.globalAlpha = alpha;
      for (const [dx, dy, r] of [[0, 0, 1], [0.9, 0.12, 0.72], [-0.9, 0.14, 0.66], [0.35, -0.3, 0.6]]) {
        ctx.beginPath(); ctx.ellipse(cx + dx * s, cy + dy * s * 0.4, s * r, s * r * 0.34, 0, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };
  cloudLayer(-skyOff * 0.5, H * 0.1, W * 0.04, 0.4, def.sky[1]);
  cloudLayer(-skyOff, H * 0.19, W * 0.052, 0.5, def.sky[2]);
  cloudLayer(-skyOff * 1.6 + 0.3, H * 0.28, W * 0.042, 0.55, def.sky[3]);
  // birds
  ctx.strokeStyle = 'rgba(30,20,50,0.8)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const bx = ((i * 0.13 + shotT * 0.008 - skyOff * 0.7) % 1.1) * W;
    const by = H * (0.16 + (i % 4) * 0.045) + Math.sin(shotT * 2 + i) * 5;
    const flap = Math.sin(shotT * 9 + i * 1.8) * 5, s = 9 + (i % 3) * 3;
    ctx.beginPath();
    ctx.moveTo(bx - s, by + flap); ctx.quadraticCurveTo(bx - s * 0.3, by - 3, bx, by);
    ctx.quadraticCurveTo(bx + s * 0.3, by - 3, bx + s, by + flap); ctx.stroke();
  }
  // distant mountains
  const ridge = (off, base, amp, color, seed) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, horizon + 2);
    const r = makeRng(seed);
    const peaks = [];
    for (let i = 0; i <= 14; i++) peaks.push(0.35 + r() * 0.65);
    for (let x = 0; x <= W; x += 24) {
      const u = ((x / W + off) % 1 + 1) % 1 * 14;
      const i = Math.floor(u), f = u - i;
      const hgt = peaks[i] * (1 - f) + peaks[(i + 1) % 15] * f;
      ctx.lineTo(x, base - hgt * amp);
    }
    ctx.lineTo(W, horizon + 2); ctx.closePath(); ctx.fill();
  };
  ridge(hillOff * 0.6, horizon, H * 0.22, def.sky[1], 7);
  ridge(hillOff, horizon, H * 0.14, def.sky[0], 19);
  // ferris wheel + lighthouse silhouettes on the horizon
  const fx = W * (0.3 - hillOff * 0.3), fy = horizon - H * 0.02, fr = H * 0.17;
  ctx.strokeStyle = 'rgba(24,16,48,0.92)'; ctx.lineWidth = Math.max(2, H * 0.006);
  ctx.beginPath(); ctx.moveTo(fx - fr * 0.55, fy); ctx.lineTo(fx, fy - fr); ctx.lineTo(fx + fr * 0.55, fy); ctx.stroke();
  ctx.beginPath(); ctx.arc(fx, fy - fr, fr * 0.92, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(fx, fy - fr, fr * 0.6, 0, 7); ctx.stroke();
  const cabCols = ['#ff5d8f', '#ffcf3f', '#37c8ff', '#8dff57', '#ff8a3d', '#b78bff'];
  for (let i = 0; i < 12; i++) {
    const a = shotT * 0.12 + i * Math.PI / 6;
    const cx = fx + Math.cos(a) * fr * 0.92, cy = fy - fr + Math.sin(a) * fr * 0.92;
    ctx.strokeStyle = 'rgba(24,16,48,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(fx, fy - fr); ctx.lineTo(cx, cy); ctx.stroke();
    ctx.fillStyle = cabCols[i % 6];
    ctx.beginPath(); ctx.roundRect(cx - fr * 0.09, cy - fr * 0.02, fr * 0.18, fr * 0.15, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,200,0.95)';
    ctx.fillRect(cx - fr * 0.055, cy + fr * 0.02, fr * 0.11, fr * 0.06);
  }
  ctx.fillStyle = '#fff2b8'; ctx.beginPath(); ctx.arc(fx, fy - fr, fr * 0.07, 0, 7); ctx.fill();
  const lx = W * (0.9 - hillOff * 0.35), lh = H * 0.3;
  ctx.fillStyle = '#f6f2e8';
  ctx.beginPath(); ctx.moveTo(lx - H * 0.028, horizon); ctx.lineTo(lx - H * 0.018, horizon - lh);
  ctx.lineTo(lx + H * 0.018, horizon - lh); ctx.lineTo(lx + H * 0.028, horizon); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e63b2e';
  for (let i = 0; i < 3; i++) { const f = 0.28 + i * 0.28, hw = H * (0.028 - 0.01 * f); ctx.fillRect(lx - hw, horizon - lh * f, hw * 2, lh * 0.14); }
  ctx.fillStyle = '#22263a'; ctx.fillRect(lx - H * 0.026, horizon - lh - H * 0.035, H * 0.052, H * 0.04);
  const beamA = Math.sin(shotT * 0.55) * 0.5;
  const beam = ctx.createLinearGradient(lx, horizon - lh, lx - Math.cos(beamA) * W * 0.34, horizon - lh + Math.sin(beamA) * H * 0.1);
  beam.addColorStop(0, 'rgba(255,242,184,0.5)'); beam.addColorStop(1, 'rgba(255,242,184,0)');
  ctx.fillStyle = beam; ctx.beginPath();
  ctx.moveTo(lx, horizon - lh - H * 0.015);
  ctx.lineTo(lx - Math.cos(beamA) * W * 0.34, horizon - lh + Math.sin(beamA) * H * 0.1 - H * 0.05);
  ctx.lineTo(lx - Math.cos(beamA) * W * 0.34, horizon - lh + Math.sin(beamA) * H * 0.1 + H * 0.05);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff2b8'; ctx.beginPath(); ctx.arc(lx, horizon - lh - H * 0.015, H * 0.016, 0, 7); ctx.fill();
  // sea band at the horizon with sun glitter
  const seaG = ctx.createLinearGradient(0, horizon - H * 0.01, 0, H);
  seaG.addColorStop(0, def.seaHi); seaG.addColorStop(0.12, def.sea); seaG.addColorStop(1, def.sea);
  ctx.fillStyle = seaG; ctx.fillRect(0, horizon - 1, W, H - horizon + 1);
  ctx.fillStyle = 'rgba(255,230,170,0.5)';
  const gr = makeRng(99);
  for (let i = 0; i < 70; i++) {
    const gy = horizon + 4 + gr() * H * 0.16;
    const gw = 8 + gr() * 46 * (0.4 + (gy - horizon) / (H * 0.16));
    const gx = sunX + (gr() - 0.5) * W * 0.3 * (0.3 + (gy - horizon) / (H * 0.16));
    ctx.globalAlpha = 0.16 + gr() * 0.4;
    ctx.fillRect(gx - gw / 2, gy, gw, 2);
  }
  ctx.globalAlpha = 1;
}

// ---------- road render ----------
function renderSegment(seg, x1, y1, w1, x2, y2, w2) {
  const def = track.def, alt = seg.color === 1;
  const r1 = w1 / 7.5, r2 = w2 / 7.5, l1 = w1 / 46, l2 = w2 / 46;
  // ground / sea shoulders
  ctx.fillStyle = alt ? def.groundAlt : def.ground;
  ctx.fillRect(0, y2, W, y1 - y2);
  // glittering water strips hugging both shoulders on harbor-style tracks
  if (def.scenery === 'harbor' || def.scenery === 'cliff') {
    ctx.fillStyle = def.sea;
    ctx.fillRect(0, y2, Math.max(0, x2 - w2 - r2 * 1.5), y1 - y2);
    ctx.fillRect(x2 + w2 + r2 * 1.5, y2, W, y1 - y2);
    if (seg.index % 2 === 0) {
      ctx.fillStyle = 'rgba(255,230,170,0.4)';
      const hash = ((seg.index * 2654435761) >>> 0) / 4294967296;
      const leftW = Math.max(0, x2 - w2 - r2 * 1.5), rightX = x2 + w2 + r2 * 1.5;
      const gw = Math.min(70, w2 * 0.35);
      ctx.fillRect(hash * Math.max(1, leftW - gw), y2, gw, Math.max(1, (y1 - y2) * 0.4));
      ctx.fillRect(rightX + hash * Math.max(1, W - rightX - gw), y2, gw, Math.max(1, (y1 - y2) * 0.4));
    }
  }
  poly(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, def.rumble[seg.color]);
  poly(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, def.rumble[seg.color]);
  poly(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, alt ? def.roadAlt : def.road);
  if (seg.startLine) {
    for (let i = 0; i < 10; i++) {
      const fx1 = x1 - w1 + (i / 10) * w1 * 2, fx2 = x2 - w2 + (i / 10) * w2 * 2;
      poly(fx1, y1, fx1 + w1 * 0.2, y1, fx2 + w2 * 0.2, y2, fx2, y2, (i + seg.index) % 2 ? '#f6f2e8' : '#22263a');
    }
  }
  if (seg.boostPad !== undefined) {
    const px1 = x1 + seg.boostPad * w1, px2 = x2 + seg.boostPad * w2;
    poly(px1 - w1 * 0.3, y1, px1 + w1 * 0.3, y1, px2 + w2 * 0.3, y2, px2 - w2 * 0.3, y2, 'rgba(255,154,46,0.9)');
    poly(px1 - w1 * 0.18, y1, px1 + w1 * 0.18, y1, px2 + w2 * 0.18, y2, px2 - w2 * 0.18, y2, 'rgba(255,233,94,0.95)');
  }
  if (seg.ramp !== undefined) {
    const px1 = x1 + seg.ramp * w1, px2 = x2 + seg.ramp * w2;
    poly(px1 - w1 * 0.42, y1, px1 + w1 * 0.42, y1, px2 + w2 * 0.42, y2, px2 - w2 * 0.42, y2, '#8a5a2b');
    poly(px1 - w1 * 0.42, y1, px1 + w1 * 0.42, y1, px2 + w2 * 0.42, y2 - (y1 - y2) * 0.6, px2 - w2 * 0.42, y2 - (y1 - y2) * 0.6, '#c98d4b');
    text('▲▲', (px1 + px2) / 2, (y1 + y2) / 2, Math.max(6, w1 * 0.14), '#fff6e0');
  }
  if (alt) {
    for (const laneX of [-0.36, 0.36]) {
      poly(x1 + laneX * w1 - l1, y1, x1 + laneX * w1 + l1, y1,
        x2 + laneX * w2 + l2, y2, x2 + laneX * w2 - l2, y2, def.lane);
    }
  }
}

function render() {
  drawSky();
  const player = karts[0];
  const baseSeg = findSeg(position);
  const basePct = pctRemaining(position, SEG_LEN);
  const playerSeg = findSeg(position + PLAYER_Z);
  const playerPct = pctRemaining(position + PLAYER_Z, SEG_LEN);
  const playerY = playerSeg.p1.world.y + (playerSeg.p2.world.y - playerSeg.p1.world.y) * playerPct;
  let maxY = H, x = 0, dx = -(baseSeg.curve * basePct);

  const visible = [];
  for (let n = 0; n < DRAW; n++) {
    const seg = track.segments[(baseSeg.index + n) % track.segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW, 2) * 0; // fog applied as overlay below
    seg.clip = maxY;
    const camZ = position - (seg.looped ? track.length : 0);
    project(seg.p1, playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    renderSegment(seg, seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w,
      seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w);
    // distance fog / sunset haze
    const fogA = Math.pow(n / DRAW, 2.4) * 0.55;
    if (fogA > 0.02) {
      ctx.fillStyle = track.def.fog.replace(/[\d.]+\)$/, `${fogA.toFixed(3)})`);
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    }
    maxY = seg.p1.screen.y;
    visible.push(seg);
  }

  // Sprites, boxes, peels, karts, rockets, particles — far to near.
  const kartSegs = new Map();
  for (const k of karts) {
    if (k.isPlayer) continue;
    const dz = k.progress - player.progress;
    if (dz < -(camBack > 0 ? camBack - 3.5 : 1.5) * SEG_LEN || dz > DRAW * SEG_LEN) continue;
    const seg = findSeg(k.progress);
    if (!kartSegs.has(seg.index)) kartSegs.set(seg.index, []);
    kartSegs.get(seg.index).push(k);
  }
  for (let n = visible.length - 1; n >= 0; n--) {
    const seg = visible[n];
    const scale = seg.p1.screen.scale;
    const clipH = seg.clip;
    const drawClipped = (fn) => {
      if (clipH < H) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, clipH); ctx.clip(); fn(); ctx.restore(); }
      else fn();
    };
    for (const spr of seg.sprites) {
      if (scale * ROAD_W * W / 2 > H * (spr.kind === 'arch' || spr.kind === 'gantry' ? 1.45 : 1.05)) continue;
      const sx = seg.p1.screen.x + scale * spr.offset * ROAD_W * W / 2;
      const sy = seg.p1.screen.y;
      const flip = spr.offset > 0 && !['banner', 'grandstand', 'arch', 'gantry', 'bunting'].includes(spr.kind);
      drawClipped(() => drawSprite(spr.kind, sx, sy, scale * (spr.s || 1), flip));
    }
    for (const box of seg.boxes) {
      if (box.taken || scale * ROAD_W * W / 2 > H * 0.85) continue;
      const bx = seg.p1.screen.x + scale * box.offset * ROAD_W * W / 2;
      drawClipped(() => drawItemBox(bx, seg.p1.screen.y, scale * ROAD_W * W / 2 * 0.19));
    }
    for (const peel of seg.peels) {
      if (peel.dead) continue;
      const px = seg.p1.screen.x + scale * peel.offset * ROAD_W * W / 2;
      drawClipped(() => drawPeel(px, seg.p1.screen.y, scale * ROAD_W * W / 2 * 0.17));
    }
    for (const k of kartSegs.get(seg.index) || []) {
      const pct = pctRemaining(k.progress, SEG_LEN);
      const kx = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct
        + scale * k.x * ROAD_W * W / 2;
      const ky = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
      const kw = scale * ROAD_W * W / 2 * 0.37;
      if (kw > 4) drawClipped(() => drawKart(k, kx, ky, kw, { lean: -seg.curve * 0.012 }));
    }
    for (const r of rockets) {
      if (findSeg(r.z).index !== seg.index) continue;
      const rx = seg.p1.screen.x + scale * r.x * ROAD_W * W / 2;
      drawClipped(() => drawRocket(rx, seg.p1.screen.y - scale * ROAD_W * W / 2 * 0.42, scale * ROAD_W * W / 2 * 0.16));
    }
    for (const p of particles) {
      if (findSeg(p.z).index !== seg.index) continue;
      const px = seg.p1.screen.x + scale * p.x * ROAD_W * W / 2;
      const py = seg.p1.screen.y - p.y * scale * ROAD_W * W / 2 * 0.5;
      const pr = Math.max(1.5, scale * ROAD_W * W / 2 * (p.kind === 'smoke' ? 0.16 + p.t * 0.3 : 0.07));
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life) * (p.kind === 'smoke' ? 0.55 : 0.95);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Player kart, big in the foreground.
  const bounce = Math.sin(shotT * 18) * (player.speed / MAX_SPEED) * 3;
  const lean = (keys.ArrowLeft || keys.KeyA ? -0.07 : keys.ArrowRight || keys.KeyD ? 0.07 : 0)
    + (drifting ? driftDir * 0.16 : 0);
  if (camBack > 0) {
    const seg = findSeg(player.progress);
    const pct = pctRemaining(player.progress, SEG_LEN);
    const px = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct
      + seg.p1.screen.scale * player.x * ROAD_W * W / 2;
    const py = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
    drawKart(player, px, py, seg.p1.screen.scale * ROAD_W * W / 2 * 0.37,
      { lean, flame: player.boost > 0 });
  } else {
    drawKart(player, W / 2 - (playerX * W * 0.012), H * 0.985 + bounce, W * 0.185,
      { lean, flame: player.boost > 0 });
  }
  if (drifting && camBack === 0) {
    const tier = driftTier(driftCharge);
    const sr3 = makeRng(Math.floor(shotT * 18) + 5);
    for (let i = 0; i < 22; i++) {
      const side = i % 2 ? 1 : -1;
      const px = W / 2 + side * W * (0.07 + sr3() * 0.09);
      const py = H * (0.93 + sr3() * 0.05);
      ctx.globalAlpha = 0.28 + sr3() * 0.38;
      ctx.fillStyle = '#f2f2f7';
      ctx.beginPath(); ctx.arc(px, py, 18 + sr3() * 38, 0, 7); ctx.fill();
      if (tier > 0) {
        ctx.globalAlpha = 0.85; ctx.fillStyle = DRIFT_COLORS[tier];
        ctx.beginPath(); ctx.arc(W / 2 + side * W * (0.05 + sr3() * 0.1), H * (0.95 + sr3() * 0.03), 2.5 + sr3() * 3.5, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  // speed lines at boost
  if (player.boost > 0 || player.star > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2.5;
    const sr = makeRng(Math.floor(shotT * 24));
    for (let i = 0; i < 26; i++) {
      const a = sr() * Math.PI * 2, r0 = H * (0.32 + sr() * 0.3);
      const cx = W / 2 + Math.cos(a) * r0 * 1.5, cy = H / 2 + Math.sin(a) * r0;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 30); ctx.stroke();
    }
  }
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
  drawHud();
}

// ---------- HUD ----------
function fmtTime(s) {
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`;
}
function drawHud() {
  const player = karts[0];
  const ranked = rankKarts(karts);
  const pos = ranked.indexOf(player) + 1;
  const lap = lapOf(player.progress, track.length);
  const u = Math.min(W / 1280, H / 720);
  // top-left: position + lap
  rr(18 * u, 16 * u, 196 * u, 104 * u, 16 * u, 'rgba(14,12,38,0.66)');
  text(`${pos}${['st', 'nd', 'rd'][pos - 1] || 'th'}`, 74 * u, 58 * u, 54 * u, pos === 1 ? '#ffcf3f' : '#ffffff');
  text(`/ 8`, 140 * u, 66 * u, 26 * u, 'rgba(255,255,255,0.75)', 'left');
  text(`LAP ${lap}/${LAPS}`, 116 * u, 100 * u, 24 * u, '#8ef2ff');
  // top-center: track + clock
  rr(W / 2 - 215 * u, 16 * u, 430 * u, 74 * u, 16 * u, 'rgba(14,12,38,0.55)');
  text(`🏁 ${track.def.name}`, W / 2, 42 * u, 27 * u, '#fff6e0');
  text(`${fmtTime(raceT)}   ·   ${track.def.sub}`, W / 2, 72 * u, 19 * u, 'rgba(255,255,255,0.85)', 'center', 600);
  // top-right: item slot
  rr(W - 150 * u, 16 * u, 132 * u, 104 * u, 16 * u, 'rgba(14,12,38,0.66)');
  if (item) {
    const g = ctx.createLinearGradient(0, 20 * u, 0, 120 * u);
    g.addColorStop(0, 'rgba(142,242,255,0.35)'); g.addColorStop(1, 'rgba(122,94,255,0.35)');
    rr(W - 140 * u, 26 * u, 112 * u, 84 * u, 12 * u, g);
    text(item.icon, W - 84 * u, 62 * u, 46 * u, '#ffffff');
    text(item.name, W - 84 * u, 98 * u, 15 * u, '#fff6e0');
  } else {
    text('?', W - 84 * u, 58 * u, 44 * u, 'rgba(255,255,255,0.4)');
    text('NO ITEM', W - 84 * u, 98 * u, 15 * u, 'rgba(255,255,255,0.55)');
  }
  // left standings tower
  const tw = 168 * u, th = 8 * 27 * u + 34 * u;
  rr(18 * u, 136 * u, tw, th, 14 * u, 'rgba(14,12,38,0.58)');
  text('STANDINGS', 18 * u + tw / 2, 154 * u, 16 * u, '#ffcf3f');
  ranked.forEach((k, i) => {
    const y = 182 * u + i * 27 * u;
    if (k.isPlayer) rr(24 * u, y - 12 * u, tw - 12 * u, 24 * u, 7 * u, 'rgba(255,207,63,0.3)');
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(42 * u, y, 8 * u, 0, 7); ctx.fill();
    text(`${i + 1}`, 62 * u, y, 17 * u, '#ffffff', 'left');
    text(k.name, 84 * u, y, 17 * u, k.isPlayer ? '#ffcf3f' : '#ffffff', 'left');
    const gap = (k.progress - player.progress) / SEG_LEN;
    if (!k.isPlayer) text(gap > 0 ? `+${gap.toFixed(0)}` : `${gap.toFixed(0)}`, 18 * u + tw - 12 * u, y, 14 * u, 'rgba(255,255,255,0.7)', 'right', 600);
  });
  // minimap bottom-left
  const mw = 190 * u, mh = 150 * u, mx = 18 * u, my = H - mh - 16 * u;
  rr(mx, my, mw, mh, 14 * u, 'rgba(14,12,38,0.58)');
  text('TRACK MAP', mx + mw / 2, my + 17 * u, 14 * u, '#8ef2ff');
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 5 * u; ctx.lineJoin = 'round';
  ctx.beginPath();
  outline.forEach(([px, py], i) => {
    const X = mx + 18 * u + px * (mw - 36 * u), Y = my + 32 * u + py * (mh - 46 * u);
    if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
  });
  ctx.closePath(); ctx.stroke();
  for (const k of karts) {
    const frac = ((k.progress % track.length) + track.length) % track.length / track.length;
    const idx = Math.min(outline.length - 1, Math.floor(frac * outline.length));
    const [px, py] = outline[idx];
    const X = mx + 18 * u + px * (mw - 36 * u), Y = my + 32 * u + py * (mh - 46 * u);
    ctx.fillStyle = k.color; ctx.strokeStyle = '#14102e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(X, Y, (k.isPlayer ? 7 : 5) * u, 0, 7); ctx.fill(); ctx.stroke();
  }
  // speedometer bottom-right
  const sx = W - 118 * u, sy = H - 104 * u, sr2 = 82 * u;
  const kmh = Math.round(player.speed / MAX_SPEED * 148);
  ctx.fillStyle = 'rgba(14,12,38,0.66)';
  ctx.beginPath(); ctx.arc(sx, sy, sr2, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 9 * u;
  ctx.beginPath(); ctx.arc(sx, sy, sr2 - 12 * u, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
  const frac = Math.min(1, player.speed / (MAX_SPEED * 1.38));
  const grad = ctx.createLinearGradient(sx - sr2, sy, sx + sr2, sy);
  grad.addColorStop(0, '#37c8ff'); grad.addColorStop(0.6, '#ffcf3f'); grad.addColorStop(1, '#ff3b57');
  ctx.strokeStyle = grad;
  ctx.beginPath(); ctx.arc(sx, sy, sr2 - 12 * u, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5); ctx.stroke();
  text(String(kmh), sx, sy - 8 * u, 46 * u, '#ffffff');
  text('km/h', sx, sy + 28 * u, 18 * u, 'rgba(255,255,255,0.75)', 'center', 600);
  if (player.boost > 0) text('🔥 BOOST', sx, sy + 54 * u, 17 * u, '#ff9a2e');
  // drift meter bottom-center
  if (drifting || driftCharge > 0) {
    const tier = driftTier(driftCharge);
    rr(W / 2 - 150 * u, H - 64 * u, 300 * u, 34 * u, 12 * u, 'rgba(14,12,38,0.7)');
    rr(W / 2 - 140 * u, H - 54 * u, 280 * u * driftCharge, 14 * u, 7 * u, DRIFT_COLORS[tier]);
    text(tier > 0 ? `DRIFT BOOST TIER ${tier}!` : 'DRIFTING…', W / 2, H - 47 * u, 17 * u, '#ffffff');
  }
  // controls hint
  text('↑ drive · ←→ steer · SHIFT drift · SPACE item · P pause · R restart · M mute',
    W / 2, H - 18 * u, 16 * u, 'rgba(255,255,255,0.72)', 'center', 600);
  // countdown / banner / pause / finish card
  if (state === 'countdown') {
    const n = Math.ceil(countT);
    text(n > 0 ? String(n) : 'GO!', W / 2, H * 0.3, 132 * u, n === 1 ? '#ffcf3f' : '#ffffff');
    text(`${track.def.name} — ${LAPS} laps · 8 karts · grab the ? boxes!`, W / 2, H * 0.86, 25 * u, '#fff6e0');
  } else if (bannerT > 0 && banner) {
    const scale = 1 + Math.max(0, bannerT - 1.9) * 0.6;
    text(banner, W / 2, H * 0.27, 44 * u * scale, '#ffcf3f');
  }
  if (paused) {
    ctx.fillStyle = 'rgba(10,8,30,0.55)'; ctx.fillRect(0, 0, W, H);
    text('⏸ PAUSED', W / 2, H * 0.42, 64 * u, '#ffffff');
    text('P resume · R restart · M mute', W / 2, H * 0.42 + 56 * u, 24 * u, '#fff6e0');
  }
  if (state === 'finished') {
    const pos2 = ranked.indexOf(player) + 1;
    rr(W / 2 - 320 * u, H * 0.2, 640 * u, 330 * u, 22 * u, 'rgba(14,12,38,0.82)');
    text(pos2 === 1 ? '🏆 1st PLACE — CHAMPION!' : `🏁 FINISHED ${pos2}${['st', 'nd', 'rd'][pos2 - 1] || 'th'}`, W / 2, H * 0.2 + 52 * u, 44 * u, '#ffcf3f');
    text(`${track.def.name} · time ${fmtTime(finishedAt)}`, W / 2, H * 0.2 + 94 * u, 22 * u, '#fff6e0', 'center', 600);
    ranked.forEach((k, i) => {
      const y = H * 0.2 + 132 * u + i * 24 * u;
      ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(W / 2 - 190 * u, y, 8 * u, 0, 7); ctx.fill();
      text(`${i + 1}. ${k.name}`, W / 2 - 165 * u, y, 20 * u, k.isPlayer ? '#ffcf3f' : '#ffffff', 'left');
      text(`${[15, 12, 10, 8, 6, 4, 2, 1][i]} pts`, W / 2 + 190 * u, y, 20 * u, 'rgba(255,255,255,0.85)', 'right', 600);
    });
    text('ENTER — next cup race · R — race again', W / 2, H * 0.2 + 342 * u - 34 * u, 20 * u, '#8ef2ff');
  }
}

// ---------- staged screenshots (?shot=...&seed=1, deterministic) ----------
function stageShot(name) {
  const player = karts[0];
  state = 'race'; raceT = 47.3; shotT = 12.4;
  const place = (k, aheadSegs, x) => {
    k.progress = player.progress + aheadSegs * SEG_LEN;
    k.z = increase(k.progress, 0, track.length);
    k.x = x; k.speed = MAX_SPEED * 0.86;
  };
  if (name === 'start') {
    state = 'countdown'; countT = 2.4; raceT = 0;
    // grid under the gantry: player 5th, pack ahead, grandstands both sides
    camBack = 20;
    const order = [1, 2, 3, 4, 0, 5, 6, 7];
    order.forEach((kartId, slot) => {
      const k = karts[kartId], row = Math.floor(slot / 2), col = slot % 2;
      k.progress = SEG_LEN * (38 - row * 5.5);
      k.z = k.progress;
      k.x = (col === 0 ? -0.42 : 0.42) + (row % 2 ? 0.2 : -0.2);
      k.speed = 0;
    });
    playerX = player.x;
    position = increase(player.progress - PLAYER_Z - SEG_LEN * camBack, 0, track.length);
  } else if (name === 'race') {
    // S-curve pack fight: player mid-pack on the big right-hander, rocket + shield + boxes
    const curveSeg = track.segments.findIndex((s, i) => i > 90 && s.curve > 4.2);
    const base = ((curveSeg > 0 ? curveSeg : 120) + 16) * SEG_LEN;
    player.progress = base; player.z = increase(base, 0, track.length);
    playerX = -0.34; player.x = playerX; player.speed = MAX_SPEED * 0.92; player.boost = 0.8;
    item = ITEMS[1];
    place(karts[1], 10, 0.38); karts[1].shield = 6;
    place(karts[2], 15, -0.55); karts[2].boost = 1;
    place(karts[3], 22, 0.55);
    place(karts[4], 7, 0.58);
    place(karts[5], -5, 0.5);
    place(karts[6], -9, -0.62);
    place(karts[7], 30, -0.05);
    rockets.push({ z: player.progress + SEG_LEN * 12, x: -0.18, speed: 0, from: 0, t: 1 });
    const boxSeg = findSeg(player.progress + SEG_LEN * 30);
    boxSeg.boxes = [-0.62, -0.21, 0.21, 0.62].map((offset) => ({ offset, taken: false, respawn: 0 }));
    findSeg(player.progress + SEG_LEN * 13).peels.push({ offset: -0.55 });
    position = increase(player.progress - PLAYER_Z, 0, track.length);
    for (let i = 0; i < 26; i++) spawnFlame(player);
    showBanner('🏮 ROCKET AWAY!', 2.1);
  } else if (name === 'drift') {
    const curveSeg = track.segments.findIndex((s, i) => i > 150 && s.curve < -4.6);
    const base = ((curveSeg > 0 ? curveSeg : 210) + 52) * SEG_LEN;
    player.progress = base; player.z = increase(base, 0, track.length);
    playerX = 0.42; player.x = playerX; player.speed = MAX_SPEED * 0.95;
    drifting = true; driftDir = -1; driftCharge = 0.92;
    item = ITEMS[0];
    place(karts[1], 8, -0.45); place(karts[2], 14, 0.3); karts[2].shield = 5;
    place(karts[3], 3.5, -0.78); place(karts[4], -6, -0.4);
    place(karts[5], 22, 0.62); place(karts[6], -11, 0.66); place(karts[7], 30, -0.1);
    const boxSeg = findSeg(player.progress + SEG_LEN * 26);
    boxSeg.boxes = [-0.62, -0.21, 0.21, 0.62].map((offset) => ({ offset, taken: false, respawn: 0 }));
    position = increase(player.progress - PLAYER_Z, 0, track.length);
    for (let i = 0; i < 90; i++) { spawnDriftFx(player); const p = particles[particles.length - 1]; p.x += (rng() - 0.5) * 0.9; p.y += rng() * 0.5; p.z -= rng() * SEG_LEN * 2; }
    showBanner('💨 TIER-3 DRIFT!', 2.1);
  } else if (name === 'finish') {
    const base = track.length * LAPS + SEG_LEN * 30;
    camBack = 9;
    player.progress = base; player.z = increase(base, 0, track.length);
    playerX = 0.05; player.x = playerX; player.speed = MAX_SPEED * 1.05; player.boost = 1.2;
    player.star = 4; item = ITEMS[4]; raceT = 158.6;
    place(karts[1], -2.5, -0.78); place(karts[2], -4.5, 0.8); place(karts[3], -8, -0.3);
    place(karts[4], -13, 0.4); place(karts[5], -18, -0.7); place(karts[6], -24, 0.1);
    place(karts[7], -31, -0.45);
    position = increase(player.progress - PLAYER_Z - SEG_LEN * camBack, 0, track.length);
    spawnConfetti(320);
    for (const c of confetti) { c.y = rng() * H * 0.75; c.vy = 40 + rng() * 90; }
    showBanner('🏆 1st PLACE!', 2.1);
  }
  skyOff = 0.12; hillOff = 0.2;
}

// ---------- main loop ----------
newRace(0);
if (SHOT) stageShot(SHOT);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT) update(dt);
  else { shotT += 0; } // staged shots stay frozen & deterministic
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__emberlight = { karts: () => karts, state: () => state, track: () => track };
