// Emberlight Grand Prix — pure race logic shared by the browser game and selftest.mjs.
// No DOM, no canvas: seeded RNG, track building, items, drift tiers, ranking.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const SEG_LEN = 200;      // world units per road segment
export const RUMBLE = 3;         // segments per rumble-strip colour band
export const ROAD_W = 2100;      // half-width of the asphalt
export const LAPS = 3;

export const RACERS = [
  { name: 'YOU',   color: '#ffcf3f', trim: '#e63b2e', helmet: '#fff3d6', skill: 1.0 },
  { name: 'MIRA',  color: '#ff5d8f', trim: '#7a1f4d', helmet: '#ffe3ee', skill: 0.985 },
  { name: 'KOBO',  color: '#37c8ff', trim: '#0b4f7c', helmet: '#e2f6ff', skill: 0.972 },
  { name: 'ZEPH',  color: '#8dff57', trim: '#2c6e14', helmet: '#f2ffe2', skill: 0.965 },
  { name: 'LUNA',  color: '#b78bff', trim: '#4b2a86', helmet: '#f0e8ff', skill: 0.958 },
  { name: 'RUSTY', color: '#ff8a3d', trim: '#7c3a0b', helmet: '#ffead6', skill: 0.95 },
  { name: 'PIKO',  color: '#2ee6c8', trim: '#0a5c4e', helmet: '#e0fff8', skill: 0.943 },
  { name: 'NOOR',  color: '#f2f2f2', trim: '#333a45', helmet: '#ffffff', skill: 0.936 },
];

// Six original items. `kind`: boost | rocket | shield | peel | star | storm.
export const ITEMS = [
  { id: 'ember',  name: 'Ember Boost',    icon: '🔥', kind: 'boost',  color: '#ff7a1a' },
  { id: 'lantern',name: 'Lantern Rocket', icon: '🏮', kind: 'rocket', color: '#ff3b57' },
  { id: 'tide',   name: 'Tide Shield',    icon: '🫧', kind: 'shield', color: '#37c8ff' },
  { id: 'peel',   name: 'Banana Peel',    icon: '🍌', kind: 'peel',   color: '#ffd93b' },
  { id: 'star',   name: 'Star Surge',     icon: '⭐', kind: 'star',   color: '#ffe95e' },
  { id: 'gull',   name: 'Gull Storm',     icon: '🕊️', kind: 'storm',  color: '#e8f4ff' },
];

export function rollItem(rng, position) {
  // Leaders get defensive items, trailers get the comeback tools.
  const pool = position <= 2 ? [0, 2, 3, 0, 2]
    : position <= 5 ? [0, 1, 2, 3, 4]
    : [1, 4, 5, 0, 1, 4];
  return ITEMS[pool[Math.floor(rng() * pool.length)]];
}

// Drift charge 0..1 -> boost tier. Three tiers: blue, orange, violet.
export function driftTier(charge) {
  if (charge >= 0.85) return 3;
  if (charge >= 0.55) return 2;
  if (charge >= 0.28) return 1;
  return 0;
}
export const DRIFT_BOOST_TIME = [0, 0.7, 1.25, 1.9];
export const DRIFT_COLORS = ['#9adcff', '#3fa9ff', '#ff9a2e', '#c95eff'];

// Four cup tracks. Each is a list of [enter, hold, leave, curve, hill] road pieces.
export const TRACKS = [
  {
    name: 'Emberlight Harbor', sub: 'Sunset Bay · Cup Race 1/4',
    sky: ['#2b1b5e', '#8e2a6e', '#ff7a45', '#ffd98a'], sun: '#fff2b8',
    sea: '#1d5f8a', seaHi: '#ffd98a', ground: '#2e7d6b', groundAlt: '#35917c',
    road: '#4a4f63', roadAlt: '#51576e', rumble: ['#e63b2e', '#f6f2e8'],
    lane: '#ffe9a8', scenery: 'harbor', fog: 'rgba(255,150,90,0.16)',
    pieces: [
      [25, 25, 25, 0, 0], [30, 30, 30, 2.2, 12], [25, 25, 25, -3.4, -8],
      [35, 35, 35, 4.6, 20], [20, 20, 20, 0, 34], [30, 30, 30, -5.2, -22],
      [25, 25, 25, 3.1, 6], [40, 40, 40, -2.4, 14], [20, 20, 20, 0, -30],
      [30, 30, 30, 5.6, 10], [25, 25, 25, -4.4, -12], [35, 35, 35, 1.8, 0],
    ],
  },
  {
    name: 'Lantern Old Town', sub: 'Rooftop Lanes · Cup Race 2/4',
    sky: ['#101c4e', '#3d2a7a', '#b8457c', '#ffb36b'], sun: '#ffe9c4',
    sea: '#274b73', seaHi: '#ffb36b', ground: '#5b4a7a', groundAlt: '#66548a',
    road: '#454a5e', roadAlt: '#4c5268', rumble: ['#ffb36b', '#3d2a7a'],
    lane: '#ffd9a8', scenery: 'town', fog: 'rgba(184,69,124,0.15)',
    pieces: [
      [20, 20, 20, 0, 6], [25, 25, 25, -3.8, 16], [25, 25, 25, 4.4, -6],
      [30, 30, 30, -5.4, 24], [20, 20, 20, 2.6, -18], [35, 35, 35, 0, 40],
      [25, 25, 25, 5.8, -26], [30, 30, 30, -2.8, 8], [20, 20, 20, -4.8, -10],
      [30, 30, 30, 3.6, 18], [25, 25, 25, 0, -20],
    ],
  },
  {
    name: 'Coral Cliff Run', sub: 'Sky Bridge · Cup Race 3/4',
    sky: ['#0d3b66', '#1d7a9e', '#7fd8c8', '#fff3c4'], sun: '#ffffff',
    sea: '#12809e', seaHi: '#bff6ff', ground: '#e8b06e', groundAlt: '#f0bc7e',
    road: '#5a5f72', roadAlt: '#61677c', rumble: ['#12809e', '#fff6e0'],
    lane: '#ffffff', scenery: 'cliff', fog: 'rgba(127,216,200,0.14)',
    pieces: [
      [25, 25, 25, 1.6, 18], [30, 30, 30, -4.8, 30], [20, 20, 20, 0, -36],
      [35, 35, 35, 5.4, 12], [25, 25, 25, -3.2, -14], [30, 30, 30, 4.2, 38],
      [20, 20, 20, -5.8, -30], [35, 35, 35, 2.4, 6], [25, 25, 25, 0, -8],
      [30, 30, 30, -2.2, 22],
    ],
  },
  {
    name: 'Aurora Summit', sub: 'Night Final · Cup Race 4/4',
    sky: ['#050914', '#0d2b4e', '#14586e', '#3fd8b0'], sun: '#dffcf2',
    sea: '#0d3350', seaHi: '#3fd8b0', ground: '#dfeaf2', groundAlt: '#cfe0ee',
    road: '#3d4457', roadAlt: '#444c61', rumble: ['#3fd8b0', '#eaf6ff'],
    lane: '#bff6ff', scenery: 'aurora', fog: 'rgba(63,216,176,0.12)',
    pieces: [
      [20, 20, 20, 0, 10], [30, 30, 30, 4.8, 26], [25, 25, 25, -5.6, -16],
      [35, 35, 35, 3.4, 42], [20, 20, 20, -2.6, -34], [30, 30, 30, 6.0, 8],
      [25, 25, 25, -4.2, 20], [30, 30, 30, 0, -24], [25, 25, 25, 5.0, 14],
      [30, 30, 30, -3.0, -6],
    ],
  },
];

const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const lastY = (segs) => (segs.length === 0 ? 0 : segs[segs.length - 1].p2.world.y);

export function buildTrack(trackIndex, rng) {
  const def = TRACKS[trackIndex % TRACKS.length];
  const segs = [];
  const addSeg = (curve, y) => {
    const n = segs.length;
    segs.push({
      index: n, curve,
      p1: { world: { y: lastY(segs), z: n * SEG_LEN }, camera: {}, screen: {} },
      p2: { world: { y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
      sprites: [], karts: [], boxes: [], peels: [],
      color: Math.floor(n / RUMBLE) % 2,
      fog: 0, clip: 0, looped: false,
    });
  };
  const addRoad = (enter, hold, leave, curve, hill) => {
    const startY = lastY(segs);
    const endY = startY + hill * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSeg(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSeg(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSeg(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  };
  for (const p of def.pieces) addRoad(p[0], p[1], p[2], p[3], p[4]);

  // Flatten the seam so the loop joins smoothly.
  const flat = 12;
  for (let i = 0; i < flat; i++) {
    const a = segs[segs.length - flat + i], b = segs[i];
    const t = i / flat;
    a.p2.world.y = a.p2.world.y * (1 - t) + segs[0].p1.world.y * t;
    b.p1.world.y = segs[0].p1.world.y;
    if (i > 0) b.p1.world.y = segs[i - 1].p2.world.y;
  }
  segs[0].p1.world.y = segs[segs.length - 1].p2.world.y;

  // Roadside dressing + item-box rows + boost pads, seeded for determinism.
  const kinds = {
    harbor: ['palm', 'lamp', 'flag', 'crate', 'palm', 'banner', 'lamp', 'boat'],
    town: ['lantern', 'house', 'lamp', 'banner', 'lantern', 'flag', 'house'],
    cliff: ['palm', 'rock', 'flag', 'lamp', 'banner', 'palm', 'rock'],
    aurora: ['pine', 'lamp', 'flag', 'pine', 'banner', 'rock', 'lamp'],
  }[def.scenery];
  for (let n = 10; n < segs.length; n++) {
    const seg = segs[n];
    if (n % 3 === 0) seg.sprites.push({ kind: kinds[Math.floor(rng() * kinds.length)], offset: -(2.0 + rng() * 2.4), s: 0.62 + rng() * 0.45 });
    if (n % 3 === 1) seg.sprites.push({ kind: kinds[Math.floor(rng() * kinds.length)], offset: 2.0 + rng() * 2.4, s: 0.62 + rng() * 0.45 });
    if (n % 71 === 20) { // grandstand + bunting stretch
      seg.sprites.push({ kind: 'grandstand', offset: -4.6, s: 0.95 });
      seg.sprites.push({ kind: 'bunting', offset: 0, s: 1 });
      seg.sprites.push({ kind: 'grandstand', offset: 4.6, s: 0.95 });
    }
    if (n % 61 === 40) seg.sprites.push({ kind: 'arch', offset: 0, s: 1 });
    if (n % 83 === 55) { // item box row across the road
      for (const off of [-0.62, -0.21, 0.21, 0.62]) seg.boxes.push({ offset: off, taken: false, respawn: 0 });
    }
    if (n % 97 === 70) seg.boostPad = (rng() < 0.5 ? -0.45 : 0.45);
    if (n % 131 === 90) seg.ramp = 0; // shortcut ramp in the middle
  }
  // Start gantry + grid paint.
  segs[44].sprites.push({ kind: 'gantry', offset: 0, s: 1 });
  segs[43].startLine = true;
  segs[44].startLine = true;

  return { def, segments: segs, length: segs.length * SEG_LEN };
}

// Minimap outline: integrate heading from segment curves, normalised to 0..1.
export function trackOutline(segments) {
  const pts = [];
  let x = 0, y = 0, heading = -Math.PI / 2;
  // Scale heading so one lap turns a full circle, like a real circuit map.
  let curveSum = 0;
  for (let i = 0; i < segments.length; i += 4) curveSum += segments[i].curve;
  const turnScale = Math.abs(curveSum) > 1 ? (Math.PI * 2) / curveSum : 0.01;
  for (let i = 0; i < segments.length; i += 4) {
    heading += segments[i].curve * turnScale;
    x += Math.cos(heading) * 4; y += Math.sin(heading) * 4;
    pts.push([x, y]);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  return pts.map(([px, py]) => [(px - minX) / w, (py - minY) / h]);
}

export function rankKarts(karts) {
  return [...karts].sort((a, b) => (b.progress - a.progress) || (a.id - b.id));
}

export function lapOf(progress, trackLength) {
  return Math.min(LAPS, Math.floor(progress / trackLength) + 1);
}

// One physics tick for a kart (used by the game for the player and by selftest).
export function stepKart(k, input, dt, maxSpeed) {
  const accel = maxSpeed / 4.2;
  if (input.up) k.speed += accel * dt * (k.boost > 0 ? 1.7 : 1);
  else k.speed -= maxSpeed * 0.22 * dt;
  if (input.down) k.speed -= maxSpeed * 0.85 * dt;
  const cap = maxSpeed * (k.boost > 0 ? 1.38 : 1) * (k.star > 0 ? 1.22 : 1);
  if (k.offroad && k.boost <= 0 && k.star <= 0) k.speed -= maxSpeed * 0.9 * dt;
  k.speed = Math.max(0, Math.min(cap, k.speed));
  const steer = 2.6 * dt * (k.speed / maxSpeed);
  if (input.left) k.x -= steer * (input.drift ? 1.55 : 1);
  if (input.right) k.x += steer * (input.drift ? 1.55 : 1);
  k.x = Math.max(-2.6, Math.min(2.6, k.x));
  k.offroad = Math.abs(k.x) > 1.05;
  k.progress += k.speed * dt;
  if (k.boost > 0) k.boost -= dt;
  if (k.star > 0) k.star -= dt;
  if (k.shield > 0) k.shield -= dt;
  if (k.spin > 0) { k.spin -= dt; k.speed = Math.min(k.speed, maxSpeed * 0.18); }
  return k;
}
