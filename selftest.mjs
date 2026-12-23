// Selftest for Emberlight Grand Prix pure logic — `node selftest.mjs`.
import assert from 'node:assert';
import { makeRng, SEG_LEN, LAPS, RACERS, ITEMS, rollItem, driftTier, DRIFT_BOOST_TIME,
  TRACKS, buildTrack, trackOutline, rankKarts, lapOf, stepKart } from './game/src/logic.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

check('seeded RNG is deterministic and in [0,1)', () => {
  const a = makeRng(7), b = makeRng(7);
  for (let i = 0; i < 500; i++) {
    const v = a();
    assert.strictEqual(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

check('8 named racers, 6 items, 4 tracks', () => {
  assert.strictEqual(RACERS.length, 8);
  assert.strictEqual(new Set(RACERS.map((r) => r.name)).size, 8);
  assert.strictEqual(ITEMS.length, 6);
  assert.strictEqual(new Set(ITEMS.map((i) => i.kind)).size, 6);
  assert.strictEqual(TRACKS.length, 4);
});

check('every track builds with curves, hills, boxes, dressing', () => {
  for (let t = 0; t < 4; t++) {
    const { segments, length } = buildTrack(t, makeRng(100 + t));
    assert.ok(segments.length > 400, `track ${t} too short: ${segments.length}`);
    assert.strictEqual(length, segments.length * SEG_LEN);
    assert.ok(Math.max(...segments.map((s) => Math.abs(s.curve))) > 4, 'needs hard curves');
    assert.ok(Math.max(...segments.map((s) => s.p2.world.y)) > 4000, 'needs hills');
    const boxes = segments.reduce((n, s) => n + s.boxes.length, 0);
    const sprites = segments.reduce((n, s) => n + s.sprites.length, 0);
    assert.ok(boxes >= 16, `item boxes: ${boxes}`);
    assert.ok(sprites > 200, `sprites: ${sprites}`);
    assert.ok(segments.some((s) => s.boostPad !== undefined), 'boost pads');
    assert.ok(segments.some((s) => s.ramp !== undefined), 'shortcut ramps');
    assert.ok(segments.some((s) => s.startLine), 'start line');
    // loop seam joins without a cliff
    const seam = Math.abs(segments[0].p1.world.y - segments[segments.length - 1].p2.world.y);
    assert.ok(seam < SEG_LEN, `seam jump ${seam}`);
  }
});

check('track outline is normalised for the minimap', () => {
  const { segments } = buildTrack(0, makeRng(5));
  const pts = trackOutline(segments);
  assert.ok(pts.length > 80);
  for (const [x, y] of pts) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
});

check('item rolls favour defence in front, comeback tools behind', () => {
  const rng = makeRng(3);
  const front = new Set(), back = new Set();
  for (let i = 0; i < 400; i++) front.add(rollItem(rng, 1).kind);
  for (let i = 0; i < 400; i++) back.add(rollItem(rng, 8).kind);
  assert.ok(!front.has('storm') && !front.has('rocket'), [...front].join(','));
  assert.ok(back.has('storm') && back.has('rocket') && back.has('star'));
});

check('drift tiers: 3 thresholds, longer boost each tier', () => {
  assert.strictEqual(driftTier(0), 0);
  assert.strictEqual(driftTier(0.3), 1);
  assert.strictEqual(driftTier(0.6), 2);
  assert.strictEqual(driftTier(0.9), 3);
  assert.ok(DRIFT_BOOST_TIME[1] < DRIFT_BOOST_TIME[2]);
  assert.ok(DRIFT_BOOST_TIME[2] < DRIFT_BOOST_TIME[3]);
});

check('physics: accelerate, cap, boost cap, offroad drag, spin cap', () => {
  const MAX = SEG_LEN * 62;
  const k = { x: 0, speed: 0, progress: 0, boost: 0, star: 0, shield: 0, spin: 0, offroad: false };
  for (let i = 0; i < 600; i++) stepKart(k, { up: true }, 1 / 60, MAX);
  assert.ok(k.speed <= MAX && k.speed > MAX * 0.95, `top speed ${k.speed}`);
  assert.ok(k.progress > 0);
  k.boost = 5;
  for (let i = 0; i < 300; i++) stepKart(k, { up: true }, 1 / 60, MAX);
  assert.ok(k.speed > MAX * 1.2, `boost speed ${k.speed}`);
  const off = { x: 2, speed: MAX, progress: 0, boost: 0, star: 0, shield: 0, spin: 0, offroad: true };
  for (let i = 0; i < 120; i++) stepKart(off, { up: true }, 1 / 60, MAX);
  assert.ok(off.speed < MAX * 0.85, `offroad speed ${off.speed}`);
  const spun = { x: 0, speed: MAX, progress: 0, boost: 0, star: 0, shield: 0, spin: 2, offroad: false };
  stepKart(spun, { up: true }, 1 / 60, MAX);
  assert.ok(spun.speed <= MAX * 0.2, `spin speed ${spun.speed}`);
  const steer = { x: 0, speed: MAX, progress: 0, boost: 0, star: 0, shield: 0, spin: 0, offroad: false };
  for (let i = 0; i < 60; i++) stepKart(steer, { up: true, left: true }, 1 / 60, MAX);
  assert.ok(steer.x < -1 && steer.offroad, `steer x ${steer.x}`);
});

check('ranking + laps', () => {
  const karts = RACERS.map((r, i) => ({ id: i, progress: i * 1000 }));
  const ranked = rankKarts(karts);
  assert.strictEqual(ranked[0].id, 7);
  assert.strictEqual(ranked[7].id, 0);
  const len = 100000;
  assert.strictEqual(lapOf(0, len), 1);
  assert.strictEqual(lapOf(len * 1.5, len), 2);
  assert.strictEqual(lapOf(len * 9, len), LAPS);
});

check('full simulated race finishes in a sane time', () => {
  const { length } = buildTrack(0, makeRng(11));
  const MAX = SEG_LEN * 62;
  const k = { x: 0, speed: 0, progress: 0, boost: 0, star: 0, shield: 0, spin: 0, offroad: false };
  let t = 0;
  while (k.progress < length * LAPS && t < 600) {
    stepKart(k, { up: true }, 1 / 60, MAX);
    t += 1 / 60;
  }
  assert.ok(t > 40 && t < 300, `race time ${t.toFixed(1)}s`);
  console.log(`   (flat-out 3 laps ≈ ${t.toFixed(1)}s on track 1)`);
});

console.log(`\n${passed} checks passed — Emberlight Grand Prix logic OK`);
