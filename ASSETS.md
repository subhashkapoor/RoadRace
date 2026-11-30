# Asset licence ledger

Every third-party file the game ships or loads, with its source and licence. Add a row before committing any new asset.

| File | What | Source | Author | Licence | Downloaded | Changes we made | Notes |
|---|---|---|---|---|---|---|---|
| `game/assets/rider.glb` | Rigged humanoid ("Man Base Mesh", rigged GLB, 262k triangles, 24 bones, walk and run clips) | https://grab3d.com/models/characters/man-base-character/ | Grab3D | CC0 1.0 (public domain, no attribution required) | 2026-11-30 | None to the file. At runtime we drop its textures, paint suit, glove and boot zones from its skin weights, add a procedural helmet and boots, and drive its bones from our pose rig. | **Provenance:** Grab3D says its High Detail models "start as AI generated base meshes (Meshy)". Review before any sale or publisher deal. Not yet decimated: the optimiser couldn't run here, so it's 11 MB and 262k triangles. |
| `game/assets/bike.glb` | Sport bike | *Pending.* To be chosen on Sketchfab (CC0 or CC-BY, downloadable, no brand logos) | | | | | If CC-BY, add the credit line to the game's credits screen and README. |

## Not third-party (made in code)

The terrain, road textures, procedural bikes (used until `bike.glb` is added), the helmet, boots, weapons, tractors, Gate City, sky, clouds and grass are all generated in `game/js/`.

## Libraries and fonts (loaded from CDNs)

| Item | Licence |
|---|---|
| three.js 0.160.0 (jsDelivr) | MIT |
| Bebas Neue, Barlow Condensed (Google Fonts) | SIL Open Font License 1.1 |
