# Airplane Simulator (web)

A 3D flight simulator that runs in the browser, written in **TypeScript** with **three.js** (WebGL)
and **Web Audio**. It is a port of the Python/pygame simulator: same flight model, aircraft, maps,
crashes and sounds, but drawn with a real depth buffer and shadows, so it is smooth and runs
anywhere a browser does.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Other scripts: `npm test` (Vitest), `npm run typecheck`, `npm run build` (static site in `dist/`),
`npm run preview` (serve the build).

The build is a plain static site (relative URLs), so `dist/` can be hosted anywhere. Pushing to
`main` on GitHub deploys it to GitHub Pages through `.github/workflows/deploy.yml`
(enable Pages in the repo settings with *Source: GitHub Actions*).

Click the page (or press any key) to start: browsers only allow sound after a user gesture.

## Controls

| Key | Action |
|-----|--------|
| `W` / `S` | Nose down / nose up |
| `A` / `D` | Bank (and turn) left / right |
| `Shift` / `Ctrl` (or `E` / `Q`, `↑` / `↓`) | Throttle up / down |
| `G` | Landing gear up / down (can't be raised on the ground) |
| `B` (hold) | Air brake (wheel brake on the ground) |
| `C` (or `1`–`8`) | Change aircraft |
| `N` (or `F1`–`F5`) | Change map |
| `Space` / `Esc` | Pause / resume |
| `P` | Change view (3rd person ⇄ 1st person) |
| `T` | Skip / replay the free flight tutorial |
| `L` | City Run levels on / off |
| `V` | City Run hangar: buy and pick airliners |
| `O` | City Run: switch world |
| `F` (hold) | Shoot (City Run: gold coins, and in Worlds 2 and 3 the enemy) |
| `X` | Fire a missile (Worlds 2 and 3; it chases the enemy in the red LOCK diamond) |
| `Enter` | Next level (after finishing one) |
| `R` | Restart (after a safe landing: carry on from where you landed) |
| `K` (or the button) | Show / hide hitboxes: what can hit what, colour-coded |
| `M` | Mute / unmute |
| `H` | Show / hide the help text |

`Ctrl+W` closes a browser tab, so `E` / `Q` are there as throttle keys if you fly with `W`.
Set `INVERT_PITCH` in `src/config.ts` if you prefer `W` = climb.

## Aircraft

| Key | Aircraft | Character |
|-----|----------|-----------|
| `1` | Skylark trainer | Forgiving all-rounder |
| `2` | Barnstormer biplane | Slow, light and nimble |
| `3` | Falcon jet | Very fast, snappy roll, high landing speed; afterburner flame and roar |
| `4` | Atlas airliner | Big, heavy, sluggish; needs wide turns and gentle inputs |
| `5` | Zephyr motor-glider | Huge thin wings, very slow and floaty; lands at a crawl |
| `6` | Mule cargo twin | Two engines, high wing, heavy; steady but slow to turn |
| `7` | Vortex stunt plane | Tiny and twitchy: the fastest roll of all, made for aerobatics |
| `8` | Arrow interceptor | Delta wing, the fastest plane in the game; afterburner; lands very fast |

## Maps

| Key | Map | Look |
|-----|-----|------|
| `F1` | Home Fields | Green plains, no water |
| `F2` | Emerald Lakes | Green hills dotted with lakes |
| `F3` | Island Chain | A warm sea scattered with islands; the runway is on one |
| `F4` | Sunset Coast | Dry shores in the west, open ocean to the east, a few ponds |
| `F5` | Frozen Fjords | Snowy highlands cut by long, dark fjords and lakes |

Switching maps restarts you at the runway (always on dry land) in the same aircraft.
Land, water and shores are generated from a seeded height field, so a map is the same every time.

## Tutorial

On your first visit a free flight tutorial walks you through turning, climbing, throttle, landing gear,
slowing down, landing, taking off again and raising the gear. Press `T` to skip it, or to start it again later.

## City Run

Press `L` to fly through a walled-in city and land at your destination. Find the gap in each row of
towers, climb over the low blocks, and stay between the orange walls and under the ceiling. Past the
last towers, lower the gear (`G`), slow down and make a safe landing on the green-edged runway.
Crashing, touching down off the runway, leaving the zone or overshooting fails the level (`R` retries).

There are three worlds of ten levels. World 1, **Day City**: First Flight (with an on-screen tutorial),
Zig Zag, Up and Over, Financial District, The Gauntlet, Stepping Stones, Slalom, Narrow Streets,
Skyline and Grand Tour. World 2, **Neon Nights**, is flown after dark with oncoming planes. World 3,
**Crimson Dusk**, has twice as many planes, mostly fighters that shoot faster, and far harder turns
between the gaps. Each world opens when you finish the one before. Press `O` to switch worlds. In Worlds 2 and 3 planes fly toward you through the gaps, keeping to one
side. Big airliners must be avoided. Black and red fighters shoot at you: hold `F` to shoot back (three
hits bring one down), or weave to dodge. Five hits and you are shot down. Your bullets fly dead straight, with no homing,
at whatever is under the green crosshair. Every City Run airliner, and every fighter, carries a gun pod under
each wing; the two guns fire in turn, each round a glowing tracer (yellow-white yours, red the enemy's) with a muzzle
flash. Four missiles hang under the wings too: press `X` and one drops clear, lights its motor and, if an
enemy was in the red LOCK diamond, steers after it trailing smoke; one hit brings a fighter down. World 3 adds three more enemies: armoured gunships (eight bullet hits, and every gun fires at
once), interceptors that fire homing missiles (a red MISSILE INCOMING warning shows; they turn slowly, so break
hard when one is close, or shoot it down), and swarms of three weaving drones that each fall to one hit.
Anti-aircraft guns stand on the ground
between the towers (two a level in World 2, three in World 3): they track you and fire flak timed to burst where you
are heading, so turn or climb to spoil their aim, or knock them out (four bullet hits, or one missile). Each level unlocks when you land the one before it; `N` cycles through the
unlocked ones, and your progress is saved in the browser. Levels are defined in `src/levels.ts`.

City Run is flown in airliners only. Gold coins hang along each level: shoot one (hold `F`, in every
world) to collect it (20 each). They are yours at once, even if you crash later, and come back on every attempt. Press `V`
for the hangar and `1`–`7` to buy or pick a plane:

| Plane | Price | Character |
|-------|-------|-----------|
| Pigeon Commuter | free | Small and steady, but slow to turn |
| Swift Regional Jet | 200 | Rolls and turns faster |
| Meridian Jetliner | 500 | Agile, and can touch down faster |
| Aurora Flagship | 1000 | Sharp turns and easy landings |
| Hummingbird Shuttle | 1500 | Tiny: slips through gaps the others scrape |
| Comet Express | 2200 | Fast: for beating your best times |
| Phoenix Royale | 3000 | Small, sharp and forgiving |

## How to fly

- You start airborne over the start of the runway, heading north.
- Banking turns the plane; level the wings by releasing `A`/`D`. Banking also pulls the nose
  down, so add back-pressure (`S`) in turns.
- Climbing bleeds speed. Below stall speed the plane sinks and the nose drops: push `W` and add throttle.
- **Landing:** lower the gear (`G`), cut the throttle and hold `B` to slow down. The HUD (bottom left)
  shows the speed and sink-rate limits for your aircraft. Touch down gently, wings and nose level,
  on dry ground (the runway or anywhere else). Landing with the gear up is a crash. Water is not landable.
- **Taking off:** after a safe landing `R` parks you right there. Hold throttle, steer with
  `A`/`D`, and pull back (`S`) above the rotate speed shown on screen. Ground speed is capped at 300 km/h.
- **Crashes:** hitting the ground too fast or unlevel, or touching a mountain, building or tree with
  the body, tail, propeller or wheels, is a crash. Clipping a tree or building with only a **wing**
  snaps that wing off: it tumbles away and you keep flying, but the plane rolls toward the missing
  side and sinks. Losing the second wing is fatal.
- **Fire and water:** a crash blows the plane apart into tumbling pieces, a scorch mark and a burning
  wreck; hitting water gives a splash and the wreckage sinks.

## Layout

```
index.html           page, start screen and the two canvases (3D view + HUD)
src/main.ts          browser entry: keyboard, resize, animation loop
src/game.ts          game state and per-frame rules (no DOM / WebGL)
src/plane.ts         flight model, collision points, wing loss
src/aircraft.ts      the eight aircraft: handling, models, engine and wing data
src/meshes.ts        low-poly shape builders and the aircraft models
src/maps.ts          the five maps and the land/water height field
src/levels.ts        City Run level layouts and the city world
src/traffic.ts       World 2's oncoming planes
src/combat.ts        World 2's guns, bullets and damage
src/fleet.ts         City Run airliners, prices and rewards
src/cityview.ts      building window textures, runway beacons, flight-zone walls
src/tutorial.ts      coaching for the first City Run level
src/world.ts         runway, mountains, buildings, trees; collision queries
src/explosion.ts     crash simulation: particles, wreckage pieces, scorch, ripples
src/camera.ts        chase and cockpit camera (game coordinates)
src/sceneview.ts     three.js scene: streaming terrain, aircraft, shadow, crash effects
src/geometry.ts      game polygons -> three.js geometry (z is mirrored, see the comment)
src/hitboxes.ts      the hitbox view: collision shapes as coloured lines
src/hud.ts           flight data, help, landing panel, cockpit frame (2D canvas)
src/soundgen.ts      procedural sound waveforms (no audio files)
src/sound.ts         Web Audio playback: engines, gear, tyres, crash, fire, afterburner
tests/               Vitest tests (physics, collisions, maps, explosions, sound)
```

The game world uses x = right, y = up, z = forward; three.js looks down -z, so `geometry.ts`
mirrors z when handing geometry and transforms to three.js.
