import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { CITY_FLEET, COIN_VALUE } from '../src/fleet';
import { Combat, ENEMY_HULL, ENEMY_KINDS, FLASH_TIME, HULL, MISSILES, MISSILE_WARNING_RANGE, aimAt, lockOn } from '../src/combat';
import { batterySites } from '../src/flak';
import { TRAFFIC_HALF_SPAN, gunPositions, trafficAt } from '../src/traffic';
import type { TrafficKind } from '../src/traffic';
import { Game } from '../src/game';
import type { Controls, Hangar } from '../src/game';
import { CityWorld, LEVELS, LEVELS_PER_WORLD, levelCoins, worldOf } from '../src/levels';
import type { Sounds } from '../src/sound';
import { clamp } from '../src/vec';

const silent = new Proxy({}, { get: () => () => {} }) as Sounds;
/** A game with `beaten` levels already finished (all of them by default). */
const newGame = (beaten = LEVELS.length) => new Game(silent, () => {}, { load: () => beaten, save: () => {} });
const dot3 = (a: readonly number[], b: readonly number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const idle: Controls = { pitch: 0, roll: 0, throttle: 0, brake: false };

/** A simple pilot: aim for the next opening (or over the block), then slow down and land. */
function autopilot(game: Game): Controls {
  const level = LEVELS[game.levelIndex!], p = game.plane, [x, y, z] = p.pos;
  const row = level.rows.find((r) => r.z + 45 > z);
  const nextGap = level.rows.find((r) => r.z + 45 > z && 'gap' in r);
  let tx = !row ? level.runway.x : 'gap' in row ? row.gap : nextGap && 'gap' in nextGap ? nextGap.gap : 0;
  // Oncoming traffic nearby: take the other side of the line.
  const threat = game.traffic.find((t) => t.pos[2] - z > -20 && t.pos[2] - z < 600);
  if (threat) tx -= threat.lane / 2;
  const tz = !row ? level.runway.z : row.z - 40;
  const heading = Math.atan2(tx - x, Math.max(tz - z, 120));
  const roll = clamp((heading - p.yaw) * 2.5, -0.9, 0.9);
  // ...and climb over it too.
  const height = threat && threat.pos[2] - z < 500 ? threat.pos[1] + 30 : 0;
  let pitch = clamp((Math.max(row && 'over' in row ? row.over + 40 : 80, height) - y) / 150, -0.35, 0.35);
  // The fastest planes brake for the turns, as a person would.
  let throttle = 0, brake = p.speed > 85;
  if (!row) { // on approach: gear down, idle, brake, and follow a glide path to the runway
    if (!p.gearDown) game.toggleGear();
    throttle = -1;
    brake = p.speed > p.spec.landSpeed * 0.85;
    const height = y - p.spec.groundClearance;
    const sink = height < 20 ? 3 : p.speed > p.spec.landSpeed * 1.3 ? 0
      : clamp((height * p.speed) / Math.max(level.runway.z + 200 - z, 100), 3, 9);
    pitch = Math.asin(-sink / p.speed);
  }
  return { pitch: clamp((pitch - p.pitch) * 6, -1, 1), roll: clamp((roll - p.roll) * 4, -1, 1), throttle, brake, fire: true };
}

function play(game: Game, pilot: (g: Game) => Controls, seconds = 120): void {
  for (let i = 0; i < seconds * 60 && game.status === null; i++) game.update(1 / 60, pilot(game));
}

// each test flies whole levels, which can take several seconds on a slow machine
describe('city run', { timeout: 60_000 }, () => {
  // Worlds 1 and 2 are flown in every plane; World 3 in the slowest turner, a middling one and the fastest.
  const WORLD_3_PLANES = [0, 2, 5];
  CITY_FLEET.flatMap((plane, n) => LEVELS.map((level, i) => ({ plane, n, level, i })))
    .filter(({ n, i }) => worldOf(i) < 2 || WORLD_3_PLANES.includes(n))
    .forEach(({ plane, n, level, i }) => {
    it(`level ${i + 1} (${level.name}) can be flown and landed in the ${plane.spec.name}`, () => {
      const hangar: Hangar = { coins: 0, owned: [0, n], selected: n };
      const game = new Game(silent, () => {}, { load: () => i, save: () => {}, loadHangar: () => hangar });
      game.startLevel(i);
      expect(game.plane.spec).toBe(plane.spec);
      // World 3's fire has to be dodged and fought, which this pilot does not do: there it only
      // checks that the course itself can be flown and landed.
      if (worldOf(i) === 2) game.combat.hull = Infinity;
      play(game, autopilot);
      expect(game.status?.text, `stopped at ${game.plane.pos.map(Math.round)}`).toMatch(/Landed|complete/);
      expect(game.plane.wingLost).toBeNull();
    });
  });

  it('flying straight on hits the buildings from level 2 up', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const game = newGame();
      game.startLevel(i);
      play(game, () => idle);
      expect(game.status?.text).toMatch(/CRASHED|Out of|Missed|Overshot/); // any way of failing
    }
  });

  it('fails when you leave the zone and retries from the start', () => {
    const game = newGame();
    game.startLevel(0);
    game.plane.pos = [LEVELS[0].halfWidth + 1, 80, 100];
    game.update(1 / 60, idle);
    expect(game.status?.text).toBe('Out of the flight zone!');
    game.restart();
    expect(game.status).toBeNull();
    expect(game.plane.pos).toEqual(LEVELS[0].start);
  });

  it('unlocks a level only by landing the one before it', () => {
    let saved = 0;
    const game = new Game(silent, () => {}, { load: () => 0, save: (n) => { saved = n; } });
    game.toggleCityRun();
    game.nextLevel();
    game.cycleLevel();
    game.startLevel(1);
    expect(game.levelIndex).toBe(0);
    play(game, autopilot);
    expect(saved).toBe(1);
    game.nextLevel();
    expect(game.levelIndex).toBe(1);
    game.cycleLevel(); // level 3 is still locked: back to level 1
    expect(game.levelIndex).toBe(0);
    game.cycleLevel();
    expect(game.levelIndex).toBe(1);
  });

  it('resumes at the first unbeaten level, and L returns to free flight', () => {
    const game = newGame(2);
    game.toggleCityRun();
    expect(game.levelIndex).toBe(2);
    game.toggleCityRun();
    expect(game.levelIndex).toBeNull();
    expect(game.levelState).toBeNull();
  });

  it('does not count a touchdown off the runway, or a bad one', () => {
    const touchDown = (x: number, gear: number) => {
      const game = newGame();
      game.startLevel(0);
      const p = game.plane;
      p.pos = [x, p.spec.groundClearance + 0.01, LEVELS[0].runway.z + 100];
      p.speed = 45;
      p.pitch = -0.03;
      p.gear = gear;
      p.gearDown = gear > 0;
      game.update(1 / 60, idle);
      return game.status?.text;
    };
    expect(touchDown(0, 1)).toContain('Landed');
    expect(touchDown(100, 1)).toBe('Missed the runway!');
    expect(touchDown(0, 0)).toContain('landing gear');
  });

  it('coaches the first level only, in step with the flight', () => {
    const game = newGame();
    game.startLevel(0);
    expect(game.levelState!.tip).toContain('A or D');
    game.plane.pos = [0, 80, LEVELS[0].runway.z - 300];
    expect(game.levelState!.tip).toContain('Press G');
    game.startLevel(1);
    expect(game.levelState!.tip).toBeNull();
  });

  it('flies airliners only, and gives the free flight plane back afterwards', () => {
    const game = newGame();
    game.selectAircraft(1);
    game.startLevel(0);
    expect(game.plane.spec).toBe(CITY_FLEET[0].spec);
    game.toggleCityRun();
    expect(game.plane.spec).toBe(AIRCRAFT[1]);
  });

  it('sells better planes for coins, only from the hangar', () => {
    let saved: Hangar | null = { coins: 250, owned: [0], selected: 0 };
    const store = { load: () => 0, save: () => {}, loadHangar: () => saved, saveHangar: (h: Hangar) => { saved = structuredClone(h); } };
    const game = new Game(silent, () => {}, store);
    game.startLevel(0);
    game.selectAircraft(1);
    expect(game.plane.spec).toBe(CITY_FLEET[0].spec); // hangar closed
    game.toggleHangar();
    game.selectAircraft(2);
    expect(game.plane.spec).toBe(CITY_FLEET[0].spec); // cannot afford it
    game.selectAircraft(1);
    expect(game.plane.spec).toBe(CITY_FLEET[1].spec);
    expect(game.hangarOpen).toBe(false);
    expect(saved).toEqual({ coins: 50, owned: [0, 1], selected: 1 });
    const later = new Game(silent, () => {}, store);
    later.startLevel(0);
    expect(later.plane.spec).toBe(CITY_FLEET[1].spec);
  });

  it('pays nothing for landing, and leaves most coins for pilots who go after them', () => {
    const game = newGame();
    game.startLevel(0);
    play(game, autopilot);
    expect(game.status?.text).toContain('Landed');
    expect(game.takenCoins.size).toBeLessThan(levelCoins(LEVELS[0]).length / 2);
    expect(game.levelState!.coins).toBe(game.takenCoins.size * COIN_VALUE);
  });

  it('has two worlds of ten, the second opening once the first is finished', () => {
    expect(LEVELS.length).toBe(3 * LEVELS_PER_WORLD);
    expect(LEVELS.map((_, i) => worldOf(i))).toEqual([...Array(10).fill(0), ...Array(10).fill(1), ...Array(10).fill(2)]);
    const game = newGame(9);
    game.startLevel(0);
    game.switchWorld();
    expect(game.levelIndex).toBe(0); // still locked
    game.startLevel(9);
    play(game, autopilot);
    expect(game.status?.text).toContain('World 1 complete');
    game.nextLevel();
    expect(game.levelState).toMatchObject({ world: 2, number: 1 });
    expect((game.world as CityWorld).theme).toBe(1);
    expect(game.levelState).toMatchObject({ world: 2, number: 1 });
    game.switchWorld(); // World 3 is still locked
    expect(game.levelState).toMatchObject({ world: 2, number: 1 });
  });

  it('sends oncoming planes in World 2 only, more of them later on', () => {
    const game = newGame();
    game.startLevel(0);
    expect(game.traffic).toEqual([]);
    game.startLevel(10);
    const first = game.traffic;
    expect(first.length).toBe(2);
    play(game, () => idle, 1);
    expect(game.traffic[0].pos[2]).toBeLessThan(first[0].pos[2] - 30); // coming your way
    game.startLevel(19);
    expect(game.traffic.length).toBe(6);
  });

  it('crashes you if you fly into one', () => {
    const game = newGame();
    game.startLevel(10);
    const [x, y, z] = game.traffic[0].pos;
    game.plane.pos = [x, y, z - 20];
    for (let i = 0; i < 30 && game.status === null; i++) game.update(1 / 60, idle);
    expect(game.status?.text).toBe('CRASHED - hit another plane!');
    game.restart();
    expect(game.status).toBeNull();
    expect(game.traffic.length).toBe(2);
  });

  it('never flies the traffic through a building, and leaves room to pass it', () => {
    for (let i = LEVELS_PER_WORLD; i < LEVELS.length; i++) {
      const world = new CityWorld(LEVELS[i]);
      for (let time = 0; time < 150; time += 0.25) {
        for (const { pos: [x, y, z] } of trafficAt(LEVELS[i], 6, time)) {
          for (const dx of [-TRAFFIC_HALF_SPAN, 0, TRAFFIC_HALF_SPAN]) { // wingtip to wingtip
            const p = [x + dx, y, z] as const;
            expect(world.nearbyObjects(p).some((o) => o.hit?.(p)), `level ${i + 1} at ${p.map(Math.round)}`).toBe(false);
          }
        }
      }
    }
  });

  /** A World 2 level with the player lined up `behind` metres short of the first enemy. */
  const faceEnemy = (behind: number) => {
    const game = newGame();
    game.startLevel(10);
    const enemy = game.traffic.find((t) => t.enemy)!;
    game.plane.pos = [enemy.pos[0], enemy.pos[1], enemy.pos[2] - behind];
    return { game, enemy };
  };

  it('lets you shoot an enemy down, but not an airliner', () => {
    const { game, enemy } = faceEnemy(300);
    expect(ENEMY_HULL).toBeGreaterThan(1);
    // No aiming help, so line up with where it will be when the bullets get there (it drifts sideways).
    const later = trafficAt(LEVELS[10], 2, 0.75).find((t) => t.id === enemy.id)!;
    game.plane.pos = [later.pos[0], later.pos[1], enemy.pos[2] - 300];
    play(game, () => ({ ...idle, fire: true }), 1.5);
    expect(game.combat.downed.has(enemy.id)).toBe(true);
    expect(game.traffic.some((t) => t.id === enemy.id)).toBe(false);
    expect(game.traffic.some((t) => !t.enemy)).toBe(true);
    expect([...game.combat.downed]).toEqual([enemy.id]);
  });

  it('gets shot at, and is shot down after enough hits', () => {
    const { game } = faceEnemy(450);
    play(game, () => idle, 2.5);
    expect(game.combat.hull).toBeLessThan(HULL);
    game.restart();
    expect(game.combat.hull).toBe(HULL);
    game.combat.hull = 1;
    const enemy = game.traffic.find((t) => t.enemy)!;
    game.plane.pos = [enemy.pos[0], enemy.pos[1], enemy.pos[2] - 450];
    play(game, () => idle, 4);
    expect(game.status?.text).toBe('CRASHED - shot down!');
  });

  it('has more planes, and more fighters, in World 3', () => {
    const count = (level: number) => {
      const game = newGame();
      game.startLevel(level);
      return game.traffic;
    };
    const slots = (t: readonly { slot: number }[]) => new Set(t.map((p) => p.slot)).size;
    expect(slots(count(20))).toBe(4);
    expect(slots(count(29))).toBe(8);
    const world2 = count(19), world3 = count(29);
    expect(world3.filter((t) => t.enemy).length / world3.length).toBeGreaterThan(world2.filter((t) => t.enemy).length / world2.length);
    expect(count(20).some((t) => !t.enemy)).toBe(true);
  });

  it('does not bend bullets toward an enemy beside the crosshair', () => {
    const { game, enemy } = faceEnemy(300);
    // Line up 20 m to the side of the enemy: close, but the bullets must not bend toward it.
    game.plane.pos = [enemy.pos[0] + 20, enemy.pos[1], enemy.pos[2] - 300];
    game.update(1 / 60, { ...idle, fire: true });
    const [bullet] = game.combat.bullets.filter((b) => b.mine);
    // Straight from the wing gun through the crosshair's point, not toward the enemy.
    const aim = game.aimPoint!, speed = Math.hypot(...bullet.velocity);
    const along = bullet.velocity.reduce((sum, v, i) => sum + (v / speed) * (aim[i] - bullet.pos[i]), 0);
    const miss = Math.hypot(...bullet.pos.map((p, i) => p + (bullet.velocity[i] / speed) * along - aim[i]));
    expect(miss).toBeLessThan(0.1);
    play(game, () => ({ ...idle, fire: true }), 1.5);
    expect(game.combat.downed.has(enemy.id)).toBe(false);
  });

  it('sends bullets at what is under the crosshair, seen from the camera', () => {
    // The camera is 10 m up and 30 m back; the crosshair marks a point 400 m down the nose.
    const eye = [0, 10, -30] as const, sight = [0, 0, 400] as const;
    // 60 m out, a plane right under the crosshair is 8.6 m above the nose line: too far to hit by
    // firing straight off the nose, but it is what you are looking at, so the guns aim for it.
    const y = 10 - (10 * 90) / 430;
    const enemy = { id: 1, slot: 1, kind: 'fighter' as const, lane: 0, enemy: true, pos: [0, y, 60] as const, heading: [0, 0, -1] as const };
    expect(aimAt(eye, sight, [enemy])).toEqual(enemy.pos);
    const aside = { ...enemy, pos: [12, y, 60] as const }; // not under the crosshair
    expect(aimAt(eye, sight, [aside])).toEqual(sight);
    const combat = new Combat();
    const scene = { playerPos: [0, 0, 0] as const, playerForward: [0, 0, 1] as const, playerSpeed: 60, playerRadius: 5,
      traffic: [enemy], solid: () => false, sightFrom: eye, sightTo: sight };
    for (let i = 0; i < 40; i++) combat.update(1 / 60, { ...scene, firing: true });
    expect(combat.downed.has(1)).toBe(true);
  });

  it('hangs a gun under each wing of every City Run airliner', () => {
    for (const { spec } of CITY_FLEET) {
      expect(spec.guns.length, spec.name).toBe(2);
      const [left, right] = [...spec.guns].sort((a, b) => a[0] - b[0]);
      expect(left[0]).toBeCloseTo(-right[0]);
      expect(right[0]).toBeGreaterThan(spec.wingZone[0]); // out on the wing, clear of the body
      for (const g of spec.guns) expect(g[1]).toBeLessThan(0); // under it
    }
    expect(AIRCRAFT.every((a) => a.guns.length === 0)).toBe(true); // free flight is unarmed
  });

  it('fires from the wing guns in turn, each with a muzzle flash', () => {
    const { game } = faceEnemy(300);
    const guns = game.plane.spec.guns.map((g) => game.plane.localToWorld(g));
    game.update(1 / 60, { ...idle, fire: true });
    const first = game.combat.bullets.find((b) => b.mine)!;
    const back = (b: typeof first) => b.pos.map((p, i) => p - b.velocity[i] * b.age);
    expect(Math.hypot(...back(first).map((p, i) => p - guns[0][i]))).toBeLessThan(2);
    expect(game.combat.flashes.filter((f) => f.mine).length).toBe(1);
    play(game, () => ({ ...idle, fire: true }), 0.17);
    const mine = game.combat.bullets.filter((b) => b.mine);
    expect(mine.length).toBe(2);
    const sides = mine.map((b) => Math.sign(back(b)[0] - game.plane.pos[0]));
    expect(new Set(sides).size).toBe(2); // one from each wing
    play(game, () => idle, FLASH_TIME * 2);
    expect(game.combat.flashes.filter((f) => f.mine)).toEqual([]);
  });

  it('has enemy fighters shoot from their wing guns', () => {
    const combat = new Combat();
    const enemy = { id: 1, slot: 1, kind: 'fighter' as const, lane: 0, enemy: true, pos: [0, 100, 200] as const, heading: [0, 0, -1] as const };
    const guns = gunPositions(enemy);
    expect(guns.map((g) => Math.sign(g[0])).sort()).toEqual([-1, 1]);
    const scene = { playerPos: [0, 100, 0] as const, playerForward: [0, 0, 1] as const, playerSpeed: 60, playerRadius: 5,
      traffic: [enemy], solid: () => false, firing: false };
    combat.update(1 / 60, scene);
    const [shot] = combat.bullets;
    const start = shot.pos.map((p, i) => p - shot.velocity[i] * shot.age);
    expect(Math.min(...guns.map((g) => Math.hypot(...g.map((c, i) => c - start[i]))))).toBeLessThan(1e-6);
    expect(combat.flashes.length).toBe(1);
  });

  it('hangs missiles under the wings of every City Run airliner, in pairs', () => {
    for (const { spec } of CITY_FLEET) {
      expect(spec.pylons.length, spec.name).toBe(MISSILES);
      for (let i = 0; i < MISSILES; i += 2) {
        expect(spec.pylons[i][0]).toBeCloseTo(-spec.pylons[i + 1][0]); // fired left and right in turn
        expect(Math.abs(spec.pylons[i][0])).toBeGreaterThan(spec.wingZone[0]);
        expect(spec.pylons[i][1]).toBeLessThan(0);
      }
    }
  });

  /** One enemy hanging still at `at` (100 m up), you at 100 m up looking down +z. */
  const missileScene = (at: readonly [number, number, number], solid = (_p: readonly number[]) => false) => {
    const enemy = { id: 7, slot: 7, kind: 'fighter' as const, lane: 0, enemy: true, pos: [at[0], at[1] + 100, at[2]] as const, heading: [0, 0, -1] as const };
    return { enemy, scene: { playerPos: [0, 100, 0] as const, playerForward: [0, 0, 1] as const, playerSpeed: 60,
      playerRadius: 5, traffic: [enemy], solid, sightFrom: [0, 100, 0] as const, sightTo: [0, 100, 400] as const,
      playerPylons: [[5, 99, 0], [-5, 99, 0]] as const, firing: false } };
  };

  it('locks a missile on to the enemy near the crosshair, and one brings it down', () => {
    // 60 m off the line at 600 m: the guns would miss, but it is inside the lock.
    const { enemy, scene } = missileScene([60, 0, 600]);
    expect(lockOn(scene.sightFrom, scene.sightTo, [enemy])).toBe(enemy);
    expect(lockOn(scene.sightFrom, scene.sightTo, [{ ...enemy, pos: [400, 0, 600] }])).toBeNull(); // far off to the side
    const combat = new Combat();
    combat.update(1 / 60, { ...scene, launching: true });
    expect(combat.missiles).toHaveLength(1);
    expect(combat.missiles[0].target).toBe(7);
    for (let i = 0; i < 300 && !combat.downed.has(7); i++) combat.update(1 / 60, scene);
    expect(combat.downed.has(7)).toBe(true); // one missile is enough
    expect(combat.missiles).toEqual([]);
    expect(combat.missilesLeft).toBe(MISSILES - 1);
  });

  it('destroys an anti-aircraft gun with one missile', () => {
    const { scene } = missileScene([300, 0, 600]);
    const combat = new Combat(0.9, [[0, 2.5, 500]], 1000);
    const gun = combat.batteries[0];
    // Looking down at the gun from 100 m up, so it is the one locked on to.
    const aim = { ...scene, traffic: [], sightTo: gun.pos };
    combat.update(1 / 60, { ...aim, launching: true });
    expect(combat.missiles[0].target).toBe(gun.id);
    for (let i = 0; i < 300 && !combat.downed.has(gun.id); i++) combat.update(1 / 60, aim);
    expect(combat.downed.has(gun.id)).toBe(true);
    expect(combat.missilesLeft).toBe(MISSILES - 1);
  });

  it('puts anti-aircraft guns on the ground between the towers in Worlds 2 and 3 only', () => {
    const guns = (i: number) => {
      const game = newGame();
      game.startLevel(i);
      return game.combat.batteries;
    };
    expect(guns(0)).toEqual([]);
    expect(guns(10)).toHaveLength(2);
    expect(guns(29)).toHaveLength(3);
    for (let i = 10; i < LEVELS.length; i++) {
      const level = LEVELS[i], world = new CityWorld(level);
      for (const site of batterySites(level, 4)) {
        expect(Math.abs(site[0])).toBeLessThan(level.halfWidth);
        expect(site[1]).toBeLessThan(5); // on the ground
        expect(world.nearbyObjects(site).some((o) => o.hit?.(site)), `level ${i + 1}`).toBe(false); // not inside a tower
      }
    }
  });

  /** You flying straight and level at 70 m/s, 100 m up, past one gun. */
  const flakRun = (combat: Combat, seconds: number, fire = false) => {
    const events = { hit: 0, flak: 0 };
    for (let i = 0; i < seconds * 60; i++) {
      const z = -500 + 70 * (i / 60);
      const e = combat.update(1 / 60, { playerPos: [0, 100, z], playerForward: [0, 0, 1], playerSpeed: 70, playerRadius: 5,
        traffic: [], solid: () => false, firing: fire, sightFrom: [0, 100, z - 30], sightTo: [100, 2.5, 0] });
      events.hit += e.hit ? 1 : 0;
      events.flak += e.flak ? 1 : 0;
    }
    return events;
  };

  it('has the anti-aircraft guns fire flak that bursts around you', () => {
    const combat = new Combat(0.9, [[100, 2.5, 0]], 2);
    const { hit, flak } = flakRun(combat, 14);
    expect(flak).toBeGreaterThan(4);
    expect(hit).toBeGreaterThan(0); // flying straight and level gets you hit
    expect(hit).toBeLessThan(flak); // but not every time
    expect(combat.hull).toBe(HULL - hit);
    expect(dot3(combat.batteries[0].aim, [0, 0, 1])).toBeGreaterThan(0.5); // still tracking you, now well past
  });

  it('lets you shoot an anti-aircraft gun out, with bullets or missiles', () => {
    const shot = new Combat(0.9, [[100, 2.5, 0]], 1000);
    flakRun(shot, 6, true);
    expect(shot.downed.has(shot.batteries[0].id)).toBe(true);
    expect(shot.activeBatteries).toEqual([]);
    const shells = shot.shells.length;
    flakRun(shot, 4);
    expect(shot.shells.length).toBeLessThanOrEqual(shells); // a knocked-out gun stops firing
  });

  it('flies a missile straight when nothing is locked, leaving a smoke trail', () => {
    const { scene } = missileScene([300, 0, 600]);
    const combat = new Combat();
    combat.update(1 / 60, { ...scene, launching: true });
    expect(combat.missiles[0].target).toBeNull();
    for (let i = 0; i < 90; i++) combat.update(1 / 60, scene);
    const [m] = combat.missiles;
    expect(Math.abs(m.velocity[0])).toBeLessThan(1e-9);
    expect(m.velocity[2]).toBeGreaterThan(200); // the motor has sped it up
    expect(m.pos[1]).toBeLessThan(99); // it dropped clear of the wing first
    expect(combat.smoke.length).toBeGreaterThan(20);
    expect(combat.downed.size).toBe(0);
  });

  it('carries only a few missiles, fired from each wing in turn', () => {
    const { scene } = missileScene([300, 0, 600]);
    const combat = new Combat();
    const sides: number[] = [];
    for (let i = 0; i < 600; i++) {
      const before = combat.missiles.length;
      combat.update(1 / 60, { ...scene, launching: true });
      if (combat.missiles.length > before) sides.push(Math.sign(combat.missiles.at(-1)!.pos[0]));
    }
    expect(combat.missilesLeft).toBe(0);
    expect(sides).toEqual([1, -1, 1, -1]);
  });

  it('blows a missile up when it hits a building', () => {
    const { scene } = missileScene([300, 0, 600], (p) => p[2] > 100);
    const combat = new Combat();
    combat.update(1 / 60, { ...scene, launching: true });
    for (let i = 0; i < 180 && combat.missiles.length; i++) combat.update(1 / 60, scene);
    expect(combat.missiles).toEqual([]);
    expect(combat.blasts.length).toBe(1);
    expect(combat.blasts[0].pos[2]).toBeGreaterThan(100);
  });

  it('arms you with missiles only in Worlds 2 and 3, and reloads on a retry', () => {
    const game = newGame();
    game.startLevel(0);
    expect(game.missilesLoaded).toBe(0);
    play(game, () => ({ ...idle, missile: true }), 1);
    expect(game.combat.missiles).toEqual([]);
    game.startLevel(10);
    expect(game.missilesLoaded).toBe(MISSILES);
    play(game, () => ({ ...idle, missile: true }), 0.5);
    expect(game.missilesLoaded).toBe(MISSILES - 1);
    game.restart();
    expect(game.missilesLoaded).toBe(MISSILES);
  });

  it('sends every kind of enemy at you in World 3, and only fighters in World 2', () => {
    const kinds = (level: number, world: number) => new Set(trafficAt(LEVELS[level], 8, 0, world).map((t) => t.kind));
    expect([...kinds(19, 1)].sort()).toEqual(['airliner', 'fighter']);
    expect([...kinds(29, 2)].sort()).toEqual(['airliner', 'drone', 'fighter', 'gunship', 'interceptor']);
    // A drone slot is a swarm of three, each its own target.
    const swarm = trafficAt(LEVELS[29], 8, 0, 2).filter((t) => t.kind === 'drone');
    expect(swarm).toHaveLength(3);
    expect(new Set(swarm.map((t) => t.id)).size).toBe(3);
    expect(new Set(swarm.map((t) => t.slot)).size).toBe(1);
  });

  /** One enemy of `kind` hanging still 300 m ahead of you, 100 m up. */
  const kindScene = (kind: TrafficKind, z = 300) => {
    const enemy = { id: 3, slot: 3, kind, lane: 0, enemy: true, pos: [0, 100, z] as const, heading: [0, 0, -1] as const };
    return { enemy, scene: { playerPos: [0, 100, 0] as const, playerForward: [0, 0, 1] as const, playerSpeed: 60,
      playerRadius: 5, traffic: [enemy], solid: () => false, sightFrom: [0, 100, -30] as const, sightTo: [0, 100, 400] as const,
      firing: false } };
  };

  it('makes a gunship take many hits, a drone one, and a missile any of them', () => {
    expect(ENEMY_KINDS.gunship.hull).toBeGreaterThan(2 * ENEMY_HULL);
    expect(ENEMY_KINDS.drone.hull).toBe(1);
    for (const kind of ['gunship', 'drone', 'interceptor'] as const) {
      const { enemy, scene } = kindScene(kind);
      const shots = new Combat();
      let fired = 0;
      for (let i = 0; i < 600 && !shots.downed.has(enemy.id); i++) {
        if (shots.update(1 / 60, { ...scene, firing: true }).fired) fired++;
      }
      expect(shots.downed.has(enemy.id), kind).toBe(true);
      expect(fired, kind).toBeGreaterThanOrEqual(ENEMY_KINDS[kind].hull);
      const missile = new Combat();
      missile.update(1 / 60, { ...scene, launching: true });
      for (let i = 0; i < 300 && !missile.downed.has(enemy.id); i++) missile.update(1 / 60, scene);
      expect(missile.downed.has(enemy.id), kind).toBe(true);
    }
  });

  it('has a gunship fire every gun at once', () => {
    const { scene } = kindScene('gunship');
    const combat = new Combat();
    combat.update(1 / 60, scene);
    expect(combat.bullets.filter((b) => !b.mine)).toHaveLength(3);
  });

  it('has an interceptor fire a homing missile that chases you, and warns you of it', () => {
    const { scene } = kindScene('interceptor', 500);
    const combat = new Combat();
    const events = combat.update(1 / 60, scene);
    expect(events.enemyLaunched).toBe(true);
    expect(combat.enemyMissiles).toHaveLength(1);
    expect(combat.incomingMissile([0, 100, 0])).toBeLessThan(MISSILE_WARNING_RANGE);
    // You sit 40 m off to the side: it has to turn to get you, and does.
    const aside = { ...scene, playerPos: [40, 100, 0] as const, traffic: [] };
    for (let i = 0; i < 400 && combat.hull === HULL; i++) combat.update(1 / 60, aside);
    expect(combat.hull).toBe(HULL - 1);
    expect(combat.hitsBy.missile).toBe(1);
  });

  it('lets a hard turn shake off a homing missile, or your guns shoot it down', () => {
    const { scene } = kindScene('interceptor', 500);
    // Fly at it; once it is close, break hard to the side. It turns too slowly to follow.
    const fly = (breakAt: number) => {
      const combat = new Combat();
      combat.update(1 / 60, scene);
      let pos: [number, number, number] = [0, 100, 0], fwd: [number, number, number] = [0, 0, 1];
      for (let i = 0; i < 480; i++) {
        const near = combat.incomingMissile(pos);
        if (near !== null && near < breakAt) fwd = [1, 0, 0];
        pos = [pos[0] + fwd[0] * 70 / 60, 100, pos[2] + fwd[2] * 70 / 60];
        combat.update(1 / 60, { ...scene, traffic: [], playerPos: pos, playerForward: fwd, playerSpeed: 70 });
      }
      return combat.hull;
    };
    expect(fly(0)).toBe(HULL - 1); // flying straight on, it gets you
    expect(fly(100)).toBe(HULL); // a late break shakes it off
    const guns = new Combat();
    guns.update(1 / 60, scene);
    const m = guns.enemyMissiles[0];
    for (let i = 0; i < 200 && guns.enemyMissiles.length; i++) {
      guns.update(1 / 60, { ...scene, traffic: [], firing: true, sightFrom: [0, 100, -30], sightTo: m.pos });
    }
    expect(guns.enemyMissiles).toEqual([]);
    expect(guns.hull).toBe(HULL);
  });

  it('shows a crosshair where the guns point in every City Run level, but not in free flight', () => {
    const game = newGame();
    expect(game.aimPoint).toBeNull();
    game.startLevel(0);
    expect(game.aimPoint).not.toBeNull();
    game.startLevel(10);
    const aim = game.aimPoint!, [x, y, z] = game.plane.pos;
    expect(aim[0]).toBeCloseTo(x);
    expect(aim[1]).toBeCloseTo(y);
    expect(aim[2] - z).toBeCloseTo(400);
  });

  it('has guns for the coins in World 1, but no missiles, enemies or hull', () => {
    const game = newGame();
    game.startLevel(0);
    play(game, () => ({ ...idle, fire: true, missile: true }), 1);
    expect(game.combat.bullets.some((b) => b.mine)).toBe(true);
    expect(game.combat.missiles).toEqual([]);
    expect(game.missilesLoaded).toBe(0);
    expect(game.missileLock).toBeNull();
    expect(game.combat.bullets.some((b) => !b.mine)).toBe(false);
    expect(game.levelState!.guns).toBeNull();
  });

  it('hangs every coin in open air, inside the flight zone', () => {
    for (const level of LEVELS) {
      const world = new CityWorld(level);
      for (const coin of levelCoins(level)) {
        expect(Math.abs(coin[0])).toBeLessThan(level.halfWidth);
        expect(coin[1]).toBeLessThan(level.ceiling);
        // room for a plane all round: no building within 20 m
        for (const [dx, dz] of [[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]]) {
          const p = [coin[0] + dx, coin[1], coin[2] + dz] as const;
          expect(world.nearbyObjects(p).some((o) => o.hit?.(p))).toBe(false);
        }
      }
    }
  });

  it('collects a coin by shooting it, not by flying into it', () => {
    const game = newGame();
    game.startLevel(0);
    const [x, y, z] = levelCoins(LEVELS[0])[0];
    game.plane.pos = [x, y, z - 2];
    game.update(1 / 60, idle);
    game.update(1 / 60, idle);
    expect(game.takenCoins.size).toBe(0); // flew right through it
    // Lined up 150 m short of it, guns blazing.
    game.restart();
    game.plane.pos = [x, y, z - 150];
    play(game, () => ({ ...idle, fire: true }), 0.5);
    expect([...game.takenCoins]).toEqual([0]);
    expect(game.levelState!.coins).toBe(COIN_VALUE);
    play(game, () => ({ ...idle, fire: true }), 0.5);
    expect(game.levelState!.coins).toBe(COIN_VALUE); // only once
  });
});
