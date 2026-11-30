# Ridgeline Riot (working title): a combat motorbike racer through mountains, a hill bazaar and the snowline

A browser-first 3D combat racing game. It uses the structure that made early-90s combat bike racing fun: long illegal road races, punching and kicking rivals at speed, traffic, cops and crashes. The world is a fictional Himalayan-style mountain pass. You start in green meadows above a sea of cloud, ride through a crowded hill-town market, then climb into snow. The look follows the reference screenshot: misty, painterly-real, with strong motion blur and volumetric cloud.

> **Name and IP:** this is an original game in the genre. Ship nothing that uses EA's *Road Rash* name, logo, rider names, art, track names or music. Before any branding work, search the App Store, Play Store, Steam and trademark registries for the final title. The Apex project ran into a name collision, so do this early. Keep an asset licence ledger (`ASSETS.md`) from day one: every model, texture, HDRI and sound file, with its source and licence.

---

## 1. Why the original genre-maker felt so crazy

| Pillar | How the classic did it (1991 onward) | What we take |
|---|---|---|
| **Racing *and* fighting at once** | You rode level with a rival and punched or kicked them while steering at 100+ mph. The fight never paused the race. | Melee is always available. It is aimed by position: whoever is beside you is the target. There is no lock-on menu and no slowdown, except a short slow-mo on a takedown. |
| **Steal their weapon** | Rivals carried clubs and chains. Later games added crowbars, nunchaku and cattle prods. Hit a rider as they swing and the weapon becomes yours. | A disarm on a timed counter-hit. Weapons are loot you carry until you crash. |
| **The road fights back** | Two-way traffic, cars pulling out, animals and roadside posts. A wrong kick sends a rival, or you, into an oncoming car. | Traffic is a weapon. A kick pushes a rival sideways into a bus, a market stall or a snowbank. |
| **Spectacular crashes** | The rider flew off and the bike tumbled. You *ran back* to your bike while the pack passed you. | A physics ragdoll, a tumbling bike, then a short run back on foot. (An "auto-remount" setting is there for accessibility.) |
| **Cops** | Police bikes patrolled. If you crashed near one you were *busted*: fined and out of the race. | "Pass Wardens": patrol bikes in town and snowmobiles at the snowline. A Heat meter rises when they see you fight. |
| **Grudges and personalities** | Rivals had names, taunts between races, and they remembered who hit them. | Ten original rivals with personalities. A grudge system makes rivals target you in the next race. |
| **Money loop** | Placing well earned cash. Cash bought faster bikes. A wrecked bike cost money to repair. You had to qualify on every track to move up a level. | The same loop: place top 4 on all five tracks to unlock the next difficulty tier. A busted fine, repair costs and a bike shop. |
| **Long, scenic routes** | Each race was a long point-to-point road through a named landscape (coast, desert, forest, mountains). | Five point-to-point tracks of 4–6 km (about 3–4 minutes each) along one continuous mountain pass. |
| **Attitude** | A grungy soundtrack, trash talk and over-the-top hits. | An original high-energy soundtrack, plus barks and taunts from rivals. Hit-stop and camera kick on every hit. |

The core idea: **a race where position is contested by hand, and the road itself is a hazard you can use against people.** Everything below serves that.

---

## 2. The world: the Kesari Pass (fictional)

One road climbs from cloud-meadows to a snowbound summit gate. Each track is one stretch of the pass. Time of day moves forward across the career, so the run feels like one journey.

| # | Track | Look | Hazards and traffic | Signature moment |
|---|---|---|---|---|
| 1 | **Cloudsea Meadows** | The reference image: green slopes, wildflowers, a sea of fog below, a giant stone gate-city ahead. Golden morning. | Grazing sheep, a farm tractor, loose gravel on dirt sections. | Riding through the giant arch, where clouds pour through the gateway. |
| 2 | **Bazaar Run** | A hill-town market built on switchbacks: cloth awnings, prayer flags overhead, chai stalls, spice sacks, marigold garlands, painted trucks, signage in an invented script. Midday haze, dust in the light. | Auto-rickshaws, scooters, a cow standing in the road, a bus pulling out, pedestrians who dive aside (they are never hit), stalls you can smash through. | A narrow covered market lane. Fruit and paper go flying as the pack threads through it. |
| 3 | **Deodar Switchbacks** | A dense cedar forest, hairpins, waterfalls, wet stone. Afternoon, with light shafts through the trees. | Log trucks, rockfall, wet-road grip loss, a single-lane bridge. | A hairpin stack where you can see the pack below you. |
| 4 | **Snowline** | The first snow. Slush, then hard-packed snow, ice-blue shadows, a monastery on a ridge, yaks. Sunset. | Snowplough, yak herd, black-ice patches, slush spray that blinds you. Wardens on snowmobiles. | Snow cornices collapse after a rival is kicked into the wall. |
| 5 | **Summit Gate** | Blizzard at dusk, then night. Lantern-lit stone gate, aurora above the clouds once you break through. | Whiteout gusts, ice tunnels, an avalanche set piece. | Breaking above the storm into clear night sky for the last kilometre. |

---

## 3. Game design

### 3.1 Race rules
- **Field:** the player plus 11 rivals. Every race is point-to-point and runs 3–4 minutes.
- **Qualify:** finish 4th or better to clear the track. Clear all five to unlock the next **Tier** (Tier 1 to Tier 5). In each tier, rivals are faster and tougher and the tracks are longer.
- **Out of the race:** your bike is wrecked (bike damage reaches 0), or you are **busted** by a Warden.

### 3.2 Riding feel (arcade, not a simulator)
- **Speeds:** Lightweight class tops out at 160 km/h, Sport at 220 and Superbike at 280. Nitro is a short boost on upgraded bikes.
- **Handling:** the bike moves along the track spline (see §5.2). Steering changes its lateral offset, with lean, counter-lean and visual weight transfer. The grip coefficient depends on the surface (§3.6).
- **Off-road:** grass and verge slow you down but don't kill you. Walls, stalls and trees cause crashes above a speed threshold.
- **Wheelie:** pull back to gain a small speed boost, with a risk of looping out.

### 3.3 Combat
| Move | Input (keyboard / pad) | Effect |
|---|---|---|
| Punch | `J` / X (left) and `L` / B (right). The side is automatic if you only press one button. | Fast and low damage. Lowers the rival's **Balance**. |
| Kick | `Shift+J` / `Shift+L`, or hold the punch button | Slower. Pushes the rival 1–2 m sideways, into traffic or a wall. |
| Weapon swing | Same buttons while armed | Longer reach and more damage. The weapon has durability. |
| Block / duck | `K` / Y | Cancels the next hit and opens a counter window. |
| Disarm | Hit a rival during their wind-up (a 0.25 s window) | You take their weapon. |

- **Reach:** a target is valid within 1.3 m laterally and ±1.6 m longitudinally. A weapon extends this to 2.0 m.
- **Balance:** each rider has a Balance meter. At 0 they crash. It regenerates when they are left alone for 3 s.
- **Rider vs bike:** the player has **Rider health** (crash when it reaches 0) and **Bike damage** (wrecked at 0, which takes you out of the race).
- **Weapons (all original designs):** bamboo lathi, tow chain, tyre iron, yak-bell flail, ice axe (snow tracks only), signal flare (stuns for 1 s; Tier 3 and up).
- **Feel:** 60–90 ms hit-stop, camera kick toward the struck side, impact sparks, and a slow-mo takedown cam for 0.6 s when a rival crashes because of you.

### 3.4 Crashes and remounting
- The rider becomes a ragdoll and the bike tumbles separately. A camera cut follows the rider.
- You take control of the rider on foot and run back to the bike (auto-run if *Auto-remount* is on). Expect to lose 4–8 seconds, so crashing matters.

### 3.5 Pass Wardens (police)
- They patrol Tracks 2, 4 and 5. **Heat** rises when you fight within a Warden's view cone, and drops over time.
- At high Heat a Warden chases you and tries to bump you off. If you crash while one is within 30 m, you are **busted**: you get a fine and the race ends for you.
- You can fight Wardens too, but it raises Heat sharply.

### 3.6 Surfaces and weather
| Surface | Grip | Notes |
|---|---|---|
| Asphalt | 1.0 | |
| Dirt / gravel | 0.8 | Dust trail particles |
| Wet stone | 0.7 | Spray |
| Slush | 0.65 | Spray blinds the rider behind you |
| Packed snow | 0.6 | Snow tyres raise this to 0.8 |
| Black ice | 0.35 | Shown by a subtle shine; you'll know it once you learn it |

Weather states (clear, fog, light snow, blizzard gust) change visibility, cloud density, particles and grip.

### 3.7 Rivals and grudges
- Ten original rivals, each with a bike, a colour, a weapon preference, an aggression level (0–1), skill (0–1) and taunts. Examples: a courier who thinks she's a pro racer, a monk-turned-speed-freak, a rich kid on a superbike, a yak herder on a homebuilt dirt bike.
- **Grudge:** a rival you hit three or more times targets you in their next race. A rival you helped (by knocking down someone who was attacking them) may leave you alone.
- Short pre-race taunt cards and post-race reaction lines.

### 3.8 Career and economy
- Prize money by place: 1st $1,500, 2nd $1,000, 3rd $700, 4th $500, scaled by tier.
- Repairs cost money in proportion to damage. Being busted costs a fine of $500 × tier.
- **Bike shop:** 3 classes × 3 bikes. **Upgrades:** tyres (including snow tyres), fairing armour (less damage), nitro and suspension.
- Saves locally (localStorage) for the web build.

### 3.9 Modes
Career, Quick Race (any track you have unlocked) and Time Trial with no combat (a ghost of your best run). A later stretch goal is online "Pack Race".

---

## 4. Look and feel ("it should look real")

**Target:** the reference screenshot, which is **stylised-real** rather than photoreal. That means physically based materials, HDRI lighting, deep atmospheric haze, volumetric clouds and heavy speed blur. A browser can hit this level well. Full photorealism (scanned assets, ray tracing) needs Unreal (see §8, decision 1).

| Element | Technique |
|---|---|
| Lighting | One sun directional light with cascaded shadow maps. A CC0 HDRI sky (Poly Haven) per time of day for image-based lighting. AgX/ACES tone mapping. |
| Atmosphere | Height fog plus aerial perspective, with distant mountains shifting blue and fading. A sea of cloud below the road (§5.4). |
| Terrain | Heightmap tiles with a splat shader blending grass, rock, dirt and snow by slope and altitude. Snow coverage is a parameter that rises across the tracks. |
| Grass and flowers | Instanced blades with wind sway in the vertex shader, density by LOD ring, and a flattening trail behind bikes. |
| Trees | Instanced meshes near the camera and octahedral impostors far away. |
| Bazaar | A modular kit: stall frames, cloth awnings (vertex-animated flutter), prayer-flag lines, shopfronts and signage decals. Instanced crowd figures that dive aside when bikes come through. |
| Snow | A sparkle term in the snow shader, slush decals, tyre-track decals and blowing snow sheets. |
| Speed | Radial motion blur weighted by speed (as in the reference). Fisheye widen at high speed (§5.3). Speed lines from particles. |
| Post FX | GTAO, bloom (lanterns, aurora, sun glints), slight chromatic aberration at the edges at max speed, film grain, vignette, a colour grade LUT per track. |
| Characters | Rigged glTF riders with lean, punch, kick, block, swing, hit-react, crash and run animations. Long hair and scarf use a simple verlet chain (the reference rider's hair). |

**Assets:** HDRIs, PBR textures and some models from Poly Haven and ambientCG (both CC0). Bikes and riders come from a licensed marketplace pack or a commission. The Apex sale was blocked by artwork provenance, so log every asset in `ASSETS.md`. Do not use AI-generated imagery as shipping textures unless the licence is clear.

---

## 5. Technical plan

### 5.1 Stack
- **Vite + TypeScript + Three.js** (WebGL2 renderer, with WebGPU behind a flag later). The three shared skills target this kind of scene, and the game is playable from a link.
- **Rapier** (WASM) only for crash ragdolls and loose props (stall debris, fruit, signs). Riding is a custom kinematic model.
- **postprocessing** (pmndrs) for the effect chain. **Howler** or the WebAudio API for layered engine audio.
- Input works with keyboard, gamepad (Gamepad API) and touch (on-screen split controls).

### 5.2 Track model (key decision)
Every rider lives in **track coordinates** `(s, d)`: distance along the centre-line spline, and lateral offset from it. This is how classic combat racers stayed simple and fast:
- Ordering is just sorting by `s`. Hit tests use `|Δs|` and `|Δd|`. AI steering is a target `d`.
- World position = `spline.point(s) + spline.normal(s) * d`, plus terrain height.
- Traffic, Wardens and pedestrians use the same coordinates.

### 5.3 How the three shared skills plug in
Source: `github.com/MengTo/Skills/tree/main/agent-skills/3d`. Copy each `SKILL.md` into `.claude/skills/` in the project so the build agent loads them.

| Skill | What it gives us | How we adapt it |
|---|---|---|
| **endless-riding-parallax** | One cumulative `distance` station drives the road, wheel contact, roadside and odometer. A pool of road and verge chunks is recycled ahead of the camera. Far layers share a landscape transform so parallax falls out of depth. | Our `distance` is the player's `s` on a **finite** spline, not an endless loop. The chunk pool streams the road mesh, verges, grass, props and stalls by `s` window (−50 m to +600 m). The far mountains, gate city and cloud-sea use the depth-layer trick. Use the skill's 10-vs-100-unit marker check as a parallax unit test. |
| **scroll-fisheye-dolly-zoom** | A widen control `w` from 0 to 1. `spread = 1 + 0.72w` shrinks the camera distance and widens the FOV so the subject keeps the same screen size. A barrel-distortion pass with `curve = 0.30w²`. | Drive `w` from **speed and nitro** instead of scroll: `w = smoothstep(0.55, 1.0, speed/topSpeed)`, plus a 0.3 spike on nitro and on takedowns. The rider stays the same size while the world stretches, which gives a strong sense of speed. Respect a *Reduce motion* setting that caps `w` at 0.2. Clouds and particles go through the same distortion pass, as the skill specifies. |
| **ride-particles-and-clouds** | A fixed pool of instanced airborne particles, depth-wrapped through a 34-unit corridor with edge fades and motion streaks. Ray-marched 3D-noise clouds at half resolution, upsampled with depth, sharing the sun direction. | Particle **palettes per track**: pollen and petals (meadow), dust, paper scraps and marigold petals (bazaar), needles and mist (forest), snowflakes with streaks (snowline), blizzard sheets (summit). The cloud ray-march makes the **sea of cloud** and the gateway mist. Its density rises into fog banks and whiteout gusts on the snow tracks. Pool size by tier: 920 on desktop and 425 on mobile, as in the skill. |

### 5.4 Module layout
```
ridgeline-riot/
  src/
    main.ts               boot, loop (fixed 60 Hz sim, variable render)
    core/                 time, input (kb/pad/touch), events, save
    track/                spline, (s,d) frame, chunk streamer, surfaces, track data
    world/                terrain, sky/HDRI, fog, foliage, bazaar kit, snow
    fx/                   particles, clouds, fisheye pass, post chain, decals
    riders/               bike kinematics, rider anims, hair/scarf chain, ragdoll
    combat/               hit detection, balance/health, weapons, disarm, hit-stop
    ai/                   rival brains (race line, aggression, grudges), traffic, wardens
    game/                 race state, career, economy, shop, heat
    ui/                   HUD, rear-view mirror, menus, taunt cards
    audio/                engine layers, impacts, crowd, music
  public/assets/          glTF, KTX2 textures, HDRIs, audio
  ASSETS.md               licence ledger
```

### 5.5 AI
- **Rivals:** follow a racing line `d*(s)` with a skill-based error. Rubber-band gently by tier. Every 0.5 s, decide whether to attack: `aggression × proximity × grudge`. They use the same moves and cooldowns as the player.
- **Traffic:** lane-following agents in both directions, spawned in the streaming window. They brake for obstacles. The bazaar has dense, slow traffic and the snowline has sparse, big vehicles.
- **Pedestrians:** crowd instances with a "dive" state triggered when a bike's predicted path comes within 3 m. They are never hit, which keeps the tone comic.

### 5.6 Performance budget
| Tier | Target | Draw calls | Visible tris | Clouds | Particles | Shadows |
|---|---|---|---|---|---|---|
| High (desktop dGPU) | 60 fps @ 1440p | ≤ 400 | ≤ 2.5 M | half-res, 48 steps | 920 | 3 cascades, 2048 |
| Medium (laptop iGPU) | 60 fps @ 1080p | ≤ 250 | ≤ 1.2 M | quarter-res, 32 steps | 600 | 2 cascades |
| Low (mobile) | 30–60 fps | ≤ 150 | ≤ 500 k | impostor cloud cards | 425 | 1 cascade or blob |

Pick the quality tier automatically from a 2-second benchmark at boot. Use KTX2 textures and meshopt/Draco glTF. Asset budget: under 60 MB for the first track and lazy-load the rest.

---

## 6. Milestones and acceptance criteria

| Milestone | Scope | Done when |
|---|---|---|
| **M0 Greybox ride** (week 1) | Spline track (4 km), `(s,d)` frame, bike kinematics, chase cam, chunk streamer, fisheye-at-speed, simple terrain and fog. | You can ride 4 km start to finish at 60 fps on a laptop with no visible chunk popping. The parallax check passes (a 10-unit marker moves about 10× a 100-unit marker). Fisheye keeps the rider's screen height within ±3% between `w=0` and `w=1`. |
| **M1 Combat slice** (weeks 2–3) | 6 rivals with AI, punch/kick/block, Balance and health, one weapon plus disarm, ragdoll crash, run-back, finish order. | A full race against 6 AI rivals. You can knock a rival off with punches, kick one into a wall, steal a weapon, and crash and remount. The results screen shows the correct order. |
| **M2 Bazaar Run** (weeks 3–5) | Bazaar kit, traffic, pedestrians, breakable stalls, dust and petal particles, Wardens with Heat and busting. | Track 2 is playable. Pedestrians always dive clear. Getting busted works. 60 fps on Medium tier. |
| **M3 Meadows and Snowline** (weeks 5–7) | Track 1 hero look (cloud-sea, gate arch, grass), Track 4 snow (grip, slush, ice, snowflakes). | Side-by-side screenshots of Track 1 hold up against the reference image. A snow-tyre upgrade measurably reduces sliding. |
| **M4 Career** (weeks 7–8) | Tracks 3 and 5, tiers, money, shop, upgrades, grudges, save. | You can play from the Tier 1 start to unlocking Tier 2 without dev tools. |
| **M5 Polish and ship** (weeks 8–10) | Audio, music, HUD and mirror, menus, touch controls, quality tiers, accessibility settings. | Lighthouse performance is at least 80 on the menu, there is no console error in a full career run, and it runs on an iPhone 13-class phone at 30+ fps. |

---

## 7. Build prompt (paste into Claude Code to start M0 + M1)

```text
Build the vertical slice of "Ridgeline Riot", an original browser combat-motorbike racing game
(the genre of early-90s combat bike racers: punching and kicking rivals at speed, traffic, crashes).
Do NOT use the Road Rash name, characters, art, track names or music anywhere.

Read ridgeline-riot/PLAN.md first; it is the source of truth. This task covers milestones M0 and M1 only.

Stack: Vite + TypeScript + Three.js (WebGL2), Rapier (WASM) for ragdolls only, pmndrs postprocessing.
Load the project skills in .claude/skills/: endless-riding-parallax, scroll-fisheye-dolly-zoom,
ride-particles-and-clouds, plus threejs-fundamentals, threejs-performance and threejs-postprocessing.

Build:
1. Track: a 4 km Catmull-Rom spline climbing a hillside (Cloudsea Meadows layout), 8 m wide road.
   All riders use track coordinates (s = distance along spline, d = lateral offset). Provide
   worldFromTrack(s,d) and trackFromWorld(p).
2. Streaming: per endless-riding-parallax, one distance station (player s) drives a recycled pool of
   road/verge/grass chunks from s-50 m to s+600 m. Far mountains + a cloud-sea plane as depth layers.
3. Bike: arcade kinematics (throttle, brake, steer -> d velocity, lean visual, grip by surface,
   wheelie). Top speed 220 km/h. Chase camera with spring damping and look-ahead.
4. Fisheye: per scroll-fisheye-dolly-zoom, drive w = smoothstep(0.55,1,speed/top) (+0.3 spike on
   takedown). Keep rider screen height constant; barrel pass with curve = 0.30*w*w. Reduce-motion
   toggle caps w at 0.2.
5. Atmosphere: HDRI sky (placeholder CC0 from Poly Haven, logged in ASSETS.md), sun + cascaded
   shadows, height fog, AgX tone mapping, radial speed blur, bloom. Pollen/petal particles per
   ride-particles-and-clouds (920 desktop / 425 mobile).
6. Rivals: 6 AI riders on a racing line with skill error; decide to attack every 0.5 s from
   aggression x proximity. Same moves as the player.
7. Combat: punch left/right (J/L), kick (Shift+J/L), block (K), reach 1.3 m lateral / ±1.6 m
   longitudinal. Balance meter (crash at 0, regen after 3 s untouched), player Rider health and
   Bike damage. One weapon (bamboo lathi) carried by 2 rivals; disarm by hitting during their
   0.25 s wind-up. Hit-stop 60-90 ms, camera kick, sparks, 0.6 s slow-mo takedown cam.
8. Crash: Rapier ragdoll rider + tumbling bike, then on-foot run back to the bike (auto-remount
   setting). Kicking a rival into the roadside wall crashes them.
9. Race flow: countdown, positions by s, HUD (speed, position x/7, health, bike damage, progress
   bar), finish and results screen. Gamepad support.

Placeholder art is fine (capsule riders, box bikes) but keep materials PBR and lighting final-quality.

Acceptance (verify each in the browser preview and report the evidence):
- 60 fps on a laptop at 1080p across the full 4 km; no visible chunk popping.
- Parallax check: a marker 10 units away moves ~10x as far on screen as one 100 units away.
- Fisheye: rider screen height changes <= 3% between w=0 and w=1.
- In one race I can: knock a rival off with punches, kick one into the wall, steal the lathi,
  crash and remount, and finish with a correct results order.
- No console errors. ASSETS.md lists every external asset with source and licence.
```

---

## 8. Decisions to make before building

1. **Engine: browser (Three.js) or Unreal Engine 5.** Three.js matches the shared skills, is playable from a link and builds fast. It reaches the reference image's stylised-real quality. Unreal gets closer to true photoreal (Nanite, Lumen, Megascans) but is a much heavier build and isn't playable from a link. **Recommendation: Three.js**, and revisit after M3 if the look falls short.
2. **Platform:** desktop web first, with mobile touch at M5. Mobile-first would change the art budget.
3. **Bike and rider assets:** buy a licensed pack (fast) or commission them (unique, costs more).
4. **Title:** "Ridgeline Riot" is a placeholder. Run the store and trademark search before any branding.

## 9. Risks
| Risk | Mitigation |
|---|---|
| "Real" look too heavy for browsers | Quality tiers from M0. Clouds at half or quarter resolution. Impostors. Measure every milestone. |
| Fisheye plus blur causes motion sickness | Reduce-motion setting. Cap `w` on Low tier. Don't put fisheye on menus. |
| Combat feels floaty | Hit-stop, camera kick and sound first. Tune the reach numbers in playtests. |
| Asset provenance (the Apex lesson) | `ASSETS.md` ledger, CC0 or licensed only, no unclear AI art in shipping builds. |
| IP closeness to the classic | Original names, riders, tracks, music and UI. Genre mechanics only. |

## Sources
- Shared skills: `github.com/MengTo/Skills`, folder `agent-skills/3d/` (`endless-riding-parallax`, `scroll-fisheye-dolly-zoom`, `ride-particles-and-clouds`). The SKILL.md files were read; the `examples/check.mjs` scripts were not.
- The ride demo (`threeui.com/cloud-pass`) did not finish loading when fetched. The inspiration post on X could not be read (it returned HTTP 402).
- §1 describes the genre's classic mechanics from general knowledge of the 1990s series.
