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

Hit a rider during their weapon wind-up to steal the weapon. Kicks shove riders sideways into walls and tractors.

## Code map (game)

- `game/js/world.js`: terrain, road in track coordinates (`s` along, `d` across), walls, Gate City, finish line, sky, clouds and streamed grass
- `game/js/bike.js`: procedural sport bike, procedural rider, and the loader that puts the licensed rider model (`game/assets/rider.glb`) on the pose rig
- `game/js/rider.js`: rider poses, weapons, tractors
- `game/js/race.js`: riding, combat, disarms, crashes and the run back, rival AI, results
- `game/js/main.js`: renderer, post-processing (fisheye and speed blur), camera, input, HUD
