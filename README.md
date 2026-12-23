[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/ZyanMicky/kart-dec23-v4-src/rank.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/ZyanMicky/kart-dec23-v4-src/reward.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)

# Emberlight Grand Prix — 8 Karts · 4 Tracks · 6 Items · 3-Tier Drift · 3 Laps · 1 Sunset

A pseudo-3D kart racer in plain canvas — no libraries, no assets, fully offline.
Eight karts fight through a four-race sunset cup: a harbor S-curve under a ferris
wheel and lighthouse, lantern-lit old-town lanes, a coral cliff sky-bridge, and an
aurora summit night final.

## What's in the race

- **8 karts** — you plus MIRA, KOBO, ZEPH, LUNA, RUSTY, PIKO and NOOR, each with
  their own colours, number roundel, name plate and driving skill; gentle
  rubber-banding keeps the pack honest.
- **4 cup tracks × 3 laps** — banked S-curves, hill crests, grandstands full of
  bobbing crowds, bunting, start gantries with countdown lights, sailboats,
  glittering sea on both shoulders.
- **6 items** from glowing ?-box rows: 🔥 Ember Boost, 🏮 Lantern Rocket (homing),
  🫧 Tide Shield, 🍌 Banana Peel, ⭐ Star Surge, 🕊️ Gull Storm. Leaders roll
  defence, trailers roll comeback tools.
- **3-tier drift boost** — hold Shift through a corner: blue → orange → violet
  sparks and smoke, release for up to 1.9 s of flame.
- **Boost pads + shortcut ramps**, offroad drag, kart-to-kart bumps, spin-outs.
- **Full HUD** — position, lap, race clock, item slot, 8-kart standings tower
  with gaps, live track minimap, arc speedometer, drift meter.
- **Synth audio** — engine hum, countdown beeps, pickups, rockets, fanfare;
  WebAudio only, zero audio files.

## Controls

| Key | Action |
|---|---|
| ↑ / W (or hold mouse) | accelerate |
| ← → / A D (or mouse) | steer |
| ↓ / S | brake |
| Shift / X | drift (release for boost) |
| Space / double-click | use item |
| P / Esc | pause |
| R | restart race |
| M | mute |
| Enter | next cup race after finishing |

## Run it

```sh
node serve.ts          # http://localhost:8080
node selftest.mjs      # logic checks: physics, items, drift, ranking, laps
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts   # build the make.fun dossier
```

Staged screenshots are deterministic: `?shot=race&seed=1`, `?shot=start&seed=1`,
`?shot=drift&seed=1`, `?shot=finish&seed=1` (see `shots.json`).

Built for [make.fun](https://make.fun/?ref=3p4skphc) — come race.
