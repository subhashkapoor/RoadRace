# RoadRace

Working title: **Ridgeline Riot**, a browser combat-motorbike racer. You race through mountain meadows, a hill-town bazaar and the snowline, punching and kicking rivals at speed. It is an original game in the genre, not a remake of any existing title.

Built with plain ES modules and [three.js](https://threejs.org/) 0.160 loaded from a CDN, so there is no build step.

## What's here

| Folder | What it is |
|---|---|
| `PLAN.md` | Game design doc, technical plan, milestones and the build prompt |
| `intro/` | Intro storyboard: title, menu, the pass map, rivals and race start, over a live 3D world |
| `game/` | Playable vertical slice: Stretch 01, Cloudsea Meadows, against six AI rivals |

## Run it

Serve the repo root over HTTP. ES modules don't load from `file://`.

```bash
python3 -m http.server 4190
```

Then open `http://localhost:4190/game/` for the race, or `http://localhost:4190/intro/` for the storyboard.

## Models

`game/assets/models.json` lists which glTF models to load. A `null` entry falls back to the procedural version. Every third-party asset is recorded in [ASSETS.md](ASSETS.md) with its source and licence.

## Controls (game)

| Action | Keys | Gamepad |
|---|---|---|
| Ride / brake | `W` / `S` | RT or A / LT |
| Steer | `A` / `D` | Left stick |
| Punch left / right | `J` / `L` | X / B |
| Kick left / right | `Shift`+`J` / `Shift`+`L` | LB / RB |
| Punch nearest | `Space` | |
| Block | `K` | Y |
| Run back after a crash | Hold `W` | Hold A |
| Pause | `P` | Start |
| Graphics panel | `G` | |

Hit a rider during their weapon wind-up to steal the weapon. Kicks shove riders sideways into walls and tractors.

## Graphics switches

Press `G` for the panel, or use the number row while riding.

| Key | Effect | What it does here |
|---|---|---|
| `1` | Procedural noise | Colour variation on grass, rock, soil and leather |
| `2` | Normal maps | Surface relief on terrain, road, walls, bark and suits |
| `3` | Roughness map | Dry soil, damp mud, water, worn leather, snow |
| `4` | Ambient occlusion | Contact darkening, from the depth buffer |
| `5` | HDRI sky | The game's own HDR sky lights the scene and reflects in paint (generated, not a photo) |
| `6` | Soft shadows | Shadows sharpen at contact and soften with distance (PCSS) |
| `7` | Planar reflection | Puddles mirror the scene |
| `8` | Subsurface scattering | Light glows through grass and leaves |
| `9` | Particles | Dirt roost, puddle splashes, pollen, sparks |
| `0` | Volumetric light | Sun shafts, ray-marched through the shadow map |
| `-` | Motion blur | Velocity based, with each bike's own movement |
| `=` | Color grade | Warm highlights, teal shadows, contrast |

If the frame rate stays under 48 fps, render resolution steps down automatically.

## Code map (game)

- `game/js/surfaces.js`: tileable noise, normal maps, and the shader patches for terrain, road, stone, foliage and soft shadows
- `game/js/gfx.js`: frame pipeline (reflection, scene, occlusion, volumetric light, motion blur), sky lighting and the switches
- `game/js/dust.js`: dirt, splash and clipping particles

- `game/js/world.js`: terrain, road in track coordinates (`s` along, `d` across), walls, Gate City, finish line, sky, clouds and streamed grass
- `game/js/bike.js`: procedural sport bike, procedural rider, and the loader that puts the licensed rider model (`game/assets/rider.glb`) on the pose rig
- `game/js/rider.js`: rider poses, weapons, tractors
- `game/js/race.js`: riding, combat, disarms, crashes and the run back, rival AI, results
- `game/js/main.js`: renderer, post-processing (fisheye and speed blur), camera, input, HUD
