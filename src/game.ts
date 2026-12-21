/** Game state and the per-frame rules: flying, landing, crashing, wings, maps. No DOM or WebGL here. */
import { AIRCRAFT } from './aircraft';
import { AIM_DISTANCE, Combat, WORLD_3_HULL, lockOn } from './combat';
import type { Target } from './combat';
import { batterySites } from './flak';
import type { Aircraft } from './aircraft';
import { CITY_FLEET, COIN_RADIUS, COIN_VALUE } from './fleet';
import { FIRST_PERSON, GameCamera, VIEWS } from './camera';
import * as cfg from './config';
import { Explosion, LINGER, Piece, SMOULDER } from './explosion';
import type { LevelState, Status } from './hud';
import { CityWorld, LEVELS, LEVELS_PER_WORLD, STRIP_LENGTH, WORLD_NAMES, onStrip, worldOf } from './levels';
import { MAPS } from './maps';
import { Plane } from './plane';
import { Rng } from './rng';
import type { Sounds } from './sound';
import { add, clamp, dist, dot, scale, sub } from './vec';
import type { Vec3 } from './vec';
import { World } from './world';
import { TRAFFIC_SPEED, hitsTraffic, trafficAt } from './traffic';
import type { Traffic } from './traffic';
import type { HitboxInput } from './hitboxes';
import { FlightTutorial, tutorialTip } from './tutorial';

/** Where the number of City Run levels beaten is kept between visits. */
export interface Progress {
  load(): number;
  save(beaten: number): void;
  /** Called when the free flight tutorial is finished or skipped. */
  tutorialSeen?(): void;
  loadHangar?(): Hangar | null;
  saveHangar?(hangar: Hangar): void;
}

/** City Run money and planes (indices into CITY_FLEET). */
export interface Hangar {
  coins: number;
  owned: number[];
  selected: number;
}

export interface Controls {
  pitch: number; // +1 nose up
  roll: number; // +1 bank right
  throttle: number; // +1 more
  brake: boolean;
  fire?: boolean; // guns, in Worlds 2 and 3
  missile?: boolean; // the missile key is held
}

const RED = [255, 90, 80] as const;
const GREEN = [120, 230, 140] as const;

/** Called when the plane reaches the ground: landed safely or crashed. */
export function landingStatus(plane: Plane): Status {
  const gentle = plane.speed < plane.spec.landSpeed
    && Math.abs(plane.pitch) < cfg.LAND_MAX_ATTITUDE && Math.abs(plane.roll) < cfg.LAND_MAX_ATTITUDE
    && plane.verticalSpeed > -cfg.LAND_MAX_SINK;
  if (!plane.gearLockedDown) return { text: 'CRASHED - landing gear not down!', color: RED };
  if (gentle) return { text: 'Landed safely!', color: GREEN };
  return { text: 'CRASHED!', color: RED };
}

export class Game {
  mapIndex = 0;
  world = new World(undefined, MAPS[0]);
  readonly plane = new Plane();
  readonly camera = new GameCamera();
  viewIndex = 0;
  status: Status | null = null;
  paused = false;
  explosion: Explosion | null = null;
  wingPieces: Piece[] = [];
  /** City Run level being flown, or null in free flight. */
  levelIndex: number | null = null;
  private levelTime = 0;
  private levelDone = false;
  /** How many levels have been finished; the next one is the furthest you can play. */
  private beaten: number;
  private practised = { roll: false, pitch: false };
  /** The free flight tutorial while it is running (it waits while you are in City Run). */
  private tutorial: FlightTutorial | null = null;
  private hangar: Hangar;
  hangarOpen = false;
  /** Coins (indices into the level's list) picked up on this flight. */
  takenCoins = new Set<number>();
  /** The oncoming plane you flew into, which is gone from the sky. */
  private wrecked: number | null = null;
  combat = new Combat();
  private trafficKey = '';
  private trafficNow: Traffic[] = [];
  /** The free flight aircraft, put back when you leave City Run. */
  private freeSpec: Aircraft = AIRCRAFT[0];
  private crashInWater = false;
  private landedAt: { pos: Vec3; yaw: number } | null = null;

  constructor(private readonly sounds: Sounds, private readonly notify: (text: string, seconds?: number) => void,
    private readonly progress: Progress = { load: () => 0, save: () => {} }) {
    this.beaten = clamp(Math.trunc(progress.load()) || 0, 0, LEVELS.length);
    this.hangar = progress.loadHangar?.() ?? { coins: 0, owned: [0], selected: 0 };
  }

  get view() {
    return VIEWS[this.viewIndex];
  }

  get firstPerson(): boolean {
    return this.view === FIRST_PERSON;
  }

  // -- hitboxes -----------------------------------------------------------
  /** Draw what can collide with what (K). */
  showHitboxes = false;

  toggleHitboxes(): void {
    this.showHitboxes = !this.showHitboxes;
  }

  /** What the hitbox view needs to draw this frame, or null when it is off. */
  get hitboxInput(): HitboxInput | null {
    if (!this.showHitboxes) return null;
    const city = this.world instanceof CityWorld ? this.world : null;
    return {
      plane: this.plane, world: this.world, traffic: this.traffic,
      coins: city ? city.coins.filter((_, i) => !this.takenCoins.has(i)) : [],
      level: this.levelIndex === null ? null : LEVELS[this.levelIndex],
      guns: this.levelIndex !== null && worldOf(this.levelIndex) > 0,
    };
  }

  // -- crosshair ----------------------------------------------------------
  /** The point straight ahead of the nose that your bullets fly through, when you have guns. */
  get aimPoint(): Vec3 | null {
    if (this.levelIndex === null || worldOf(this.levelIndex) === 0 || this.status !== null) return null;
    return add(this.plane.pos, scale(this.plane.basis[0], AIM_DISTANCE));
  }

  /** Missiles still under your wings: none outside Worlds 2 and 3. */
  get missilesLoaded(): number {
    return this.aimPoint ? this.combat.missilesLeft : 0;
  }

  /** The enemy a missile fired now would chase (marked on screen), or null. */
  get missileLock(): Target | null {
    const aim = this.aimPoint;
    if (!aim || this.combat.missilesLeft === 0) return null;
    const enemies = this.traffic.filter((t) => t.enemy && !this.combat.downed.has(t.id));
    return lockOn(this.camera.pos, aim, [...enemies, ...this.combat.activeBatteries]);
  }

  /** The guns for this level: none in World 1; World 3 has more anti-aircraft guns, firing faster. */
  private newCombat(): Combat {
    const world = this.levelIndex === null ? 0 : worldOf(this.levelIndex);
    if (world === 0) return new Combat();
    const level = LEVELS[this.levelIndex!];
    return world === 2 ? new Combat(0.65, batterySites(level, 3), 2.4, WORLD_3_HULL) : new Combat(0.9, batterySites(level, 2), 2.2);
  }

  // -- player commands ----------------------------------------------------
  /** Load another map and start again at its runway (the aircraft type is kept). */
  switchMap(index: number): void {
    this.mapIndex = ((index % MAPS.length) + MAPS.length) % MAPS.length;
    this.world = new World(undefined, MAPS[this.mapIndex]);
    if (this.levelIndex !== null) this.plane.setSpec(this.freeSpec);
    this.levelIndex = null;
    this.landedAt = null;
    this.restart();
    this.notify(`Map: ${this.world.map.name}`);
  }

  // -- tutorial -----------------------------------------------------------
  startTutorial(): void {
    this.tutorial = new FlightTutorial();
  }

  /** T: skip the tutorial, or start it again. Only in free flight. */
  toggleTutorial(): void {
    if (this.levelIndex !== null) return;
    if (this.tutorial) {
      this.endTutorial('Tutorial skipped - press T to see it again');
    } else {
      this.restart();
      this.startTutorial();
    }
  }

  private endTutorial(message: string): void {
    this.tutorial = null;
    this.progress.tutorialSeen?.();
    this.notify(message, 4);
  }

  get tutorialState(): { step: number; count: number; tip: string } | null {
    if (!this.tutorial || this.levelIndex !== null) return null;
    return { step: this.tutorial.step, count: FlightTutorial.STEP_COUNT, tip: this.tutorial.tip(this.plane, this.status) };
  }

  // -- City Run -----------------------------------------------------------
  isUnlocked(index: number): boolean {
    return index >= 0 && index < LEVELS.length && index <= this.beaten;
  }

  /** Play a level. Does nothing if it is still locked. */
  startLevel(index: number): void {
    if (!this.isUnlocked(index)) return;
    if (this.levelIndex === null) this.freeSpec = this.plane.spec;
    this.levelIndex = index;
    this.plane.setSpec(CITY_FLEET[this.hangar.selected].spec);
    this.practised = { roll: false, pitch: false };
    this.world = new CityWorld(LEVELS[this.levelIndex]);
    this.landedAt = null;
    this.restart();
    const guns = worldOf(index) === 0 ? '' : '  -  F to shoot, X for missiles, and watch out for flak';
    this.notify(`World ${worldOf(index) + 1}, level ${(index % LEVELS_PER_WORLD) + 1}: land at ${LEVELS[index].destination}${guns}`, 4);
  }

  /** Enter City Run at the first level not yet beaten, or go back to free flight. */
  toggleCityRun(): void {
    if (this.levelIndex === null) this.startLevel(this.beaten < LEVELS.length ? this.beaten : 0);
    else this.switchMap(this.mapIndex);
  }

  /** N in City Run: cycle through the levels you have unlocked. */
  cycleLevel(): void {
    if (this.levelIndex === null) return;
    const next = this.levelIndex + 1;
    if (this.isUnlocked(next)) {
      this.startLevel(next);
      return;
    }
    if (this.levelIndex > 0) this.startLevel(0);
    if (next < LEVELS.length) this.notify('The next level is locked - land this one first');
  }

  /** O: jump to the next world, at the furthest level you can play there. */
  switchWorld(): void {
    if (this.levelIndex === null) return;
    const count = LEVELS.length / LEVELS_PER_WORLD;
    const other = (worldOf(this.levelIndex) + 1) % count, first = other * LEVELS_PER_WORLD;
    if (!this.isUnlocked(first)) {
      this.notify(`World ${other + 1} is locked - finish all of World ${other} first`);
      return;
    }
    this.startLevel(Math.min(this.beaten, first + LEVELS_PER_WORLD - 1));
  }

  /** Enter after finishing a level: on to the next one. */
  nextLevel(): void {
    if (this.levelIndex === null || !this.levelDone) return;
    this.startLevel((this.levelIndex + 1) % LEVELS.length);
  }

  get levelState(): LevelState | null {
    if (this.levelIndex === null) return null;
    const level = LEVELS[this.levelIndex], [x, y, z] = this.plane.pos;
    return {
      coins: this.hangar.coins,
      guns: worldOf(this.levelIndex) >= 1 ? { hull: this.combat.hull, max: this.combat.maxHull, missiles: this.combat.missilesLeft } : null,
      incoming: this.status === null ? this.combat.incomingMissile(this.plane.pos) : null,
      // metres to an oncoming plane that is on your line, or null
      warning: this.traffic.map((t) => [t.pos[0] - x, t.pos[1] - y, t.pos[2] - z])
        .filter(([dx, dy, dz]) => dz > 0 && dz < 600 && Math.abs(dx) < 30 && Math.abs(dy) < 20)
        .map(([, , dz]) => dz).sort((a, b) => a - b)[0] ?? null,
      taken: this.takenCoins.size,
      total: this.world instanceof CityWorld ? this.world.coins.length : 0,
      world: worldOf(this.levelIndex) + 1, worldName: WORLD_NAMES[worldOf(this.levelIndex)],
      number: (this.levelIndex % LEVELS_PER_WORLD) + 1, count: LEVELS_PER_WORLD, name: level.name, destination: level.destination,
      time: this.levelTime, distance: level.runway.z - z, offset: level.runway.x - x,
      approach: z > level.rows[level.rows.length - 1].z + 40,
      tip: this.levelIndex === 0 ? tutorialTip(level, this.plane, this.practised) : null,
      edge: level.halfWidth - Math.abs(x), headroom: level.ceiling - y,
    };
  }

  /** Take any coin the plane touched during this frame's movement. It is banked at once. */
  private collectCoins(prev: Vec3): void {
    if (!(this.world instanceof CityWorld)) return;
    const pos = this.plane.pos, reach = COIN_RADIUS + this.plane.spec.boundingRadius / 2;
    const step = sub(pos, prev), stepSq = dot(step, step);
    this.world.coins.forEach((coin, i) => {
      if (this.takenCoins.has(i)) return;
      const t = stepSq > 0 ? clamp(dot(sub(coin, prev), step) / stepSq, 0, 1) : 0;
      if (dist(coin, add(prev, scale(step, t))) > reach) return;
      this.takenCoins.add(i);
      this.hangar.coins += COIN_VALUE;
      this.progress.saveHangar?.(this.hangar);
      this.sounds.coin();
    });
  }

  /** Oncoming planes: only in World 2, more of them in later levels. */
  get traffic(): Traffic[] {
    if (this.levelIndex === null || worldOf(this.levelIndex) === 0) return [];
    const world = worldOf(this.levelIndex), n = Math.floor((this.levelIndex % LEVELS_PER_WORLD) / 2);
    const count = (world === 1 ? 2 : 4) + n; // World 3 has twice the planes
    // Several things ask each frame: work it out once per moment and set of casualties.
    const key = `${this.levelIndex}/${this.levelTime}/${this.wrecked}/${this.combat.downed.size}`;
    if (this.trafficKey !== key) {
      this.trafficKey = key;
      this.trafficNow = trafficAt(LEVELS[this.levelIndex], count, this.levelTime, world)
        .filter((t) => t.id !== this.wrecked && !this.combat.downed.has(t.id));
    }
    return this.trafficNow;
  }

  /** Did the plane fly into oncoming traffic during this frame? */
  private checkTraffic(prev: Vec3, dt: number): void {
    const step = sub(this.plane.pos, prev);
    for (const other of this.traffic) {
      // The two close at over 100 m/s, so also look part of the way through the frame.
      for (const back of [0, 1 / 3, 2 / 3]) {
        const then: Traffic = { ...other, pos: [other.pos[0], other.pos[1], other.pos[2] + TRAFFIC_SPEED * dt * back] };
        const points = this.plane.collisionPoints(sub(this.plane.pos, scale(step, back))).map(([, p]) => p);
        if (!hitsTraffic(then, points)) continue;
        this.wrecked = other.id;
        this.status = { text: 'CRASHED - hit another plane!', color: RED, hint: 'Press R to try again' };
        return;
      }
    }
  }

  /** Both sides' guns: only in World 2. */
  private shoot(dt: number, firing: boolean, launching: boolean): void {
    if (this.levelIndex === null || worldOf(this.levelIndex) === 0) return;
    const { plane, world, sounds, combat } = this;
    const events = combat.update(dt, {
      playerPos: plane.pos, playerForward: plane.basis[0], playerSpeed: plane.speed,
      playerRadius: plane.spec.boundingRadius, firing, traffic: this.traffic,
      playerGuns: plane.spec.guns.map((g) => plane.localToWorld(g)),
      playerPylons: plane.spec.pylons.map((g) => plane.localToWorld(g)), launching,
      sightFrom: this.camera.pos, sightTo: this.aimPoint ?? undefined,
      solid: (p) => world.solidAt(p),
    });
    if (events.fired) sounds.shot();
    if (events.launched || events.enemyLaunched) sounds.missile();
    if (events.flak) sounds.flak();
    if (events.killed) sounds.boom();
    if (events.hit) {
      sounds.wingSnap();
      if (combat.hull === 0) this.status = { text: 'CRASHED - shot down!', color: RED, hint: 'Press R to try again' };
    }
  }

  /** The wheels (or belly) reached the ground during a level: only a good landing on the runway wins. */
  private levelTouchdown(): void {
    const level = LEVELS[this.levelIndex!], plane = this.plane, [x, , z] = plane.pos;
    const hint = 'Press R to try again';
    const landing = landingStatus(plane);
    if (landing.text.startsWith('CRASHED')) {
      const why = !plane.gearLockedDown ? 'Lower the gear with G'
        : plane.speed >= plane.spec.landSpeed ? 'Too fast'
          : plane.verticalSpeed <= -cfg.LAND_MAX_SINK ? 'Came down too hard' : 'Wings and nose were not level';
      this.status = { ...landing, hint: `${why}  -  ${hint}` };
      return;
    }
    plane.pos = [x, plane.spec.groundClearance, z];
    this.sounds.touchdown(-plane.verticalSpeed);
    if (!onStrip(level, x, z)) {
      this.status = { text: 'Missed the runway!', color: RED, hint };
      return;
    }
    const last = this.levelIndex === LEVELS.length - 1;
    const worldDone = !last && (this.levelIndex! + 1) % LEVELS_PER_WORLD === 0;
    const world = worldOf(this.levelIndex!) + 1;
    const next = last ? 'R to replay, N for level 1' : `Enter for ${worldDone ? `World ${world + 1}` : 'the next level'}, R to replay`;
    this.levelDone = true;
    this.beaten = Math.max(this.beaten, this.levelIndex! + 1);
    this.progress.save(this.beaten);
    this.status = {
      text: last ? 'All levels complete!' : worldDone ? `Landed - World ${world} complete!` : `Landed at ${level.destination}!`, color: GREEN,
      hint: `${this.takenCoins.size}/${(this.world as CityWorld).coins.length} coins  -  ${this.levelTime.toFixed(1)} s  -  ${next}`,
    };
  }

  /** Has the plane left the level while still flying? */
  private checkBounds(): void {
    if (this.levelIndex === null) return;
    const level = LEVELS[this.levelIndex], [x, y, z] = this.plane.pos;
    const hint = 'Press R to try again';
    if (z > level.runway.z + STRIP_LENGTH) {
      this.status = { text: 'Overshot the runway!', color: RED, hint };
    } else if (Math.abs(x) > level.halfWidth || y > level.ceiling || z < level.start[2] - 200) {
      this.status = { text: 'Out of the flight zone!', color: RED, hint };
    }
  }

  cycleView(): void {
    this.viewIndex = (this.viewIndex + 1) % VIEWS.length;
    this.camera.snapNextUpdate();
  }

  selectAircraft(index: number | 'next'): void {
    if (this.levelIndex !== null) {
      this.selectCityPlane(index);
      return;
    }
    if (this.status !== null) return;
    const i = index === 'next' ? (AIRCRAFT.indexOf(this.plane.spec) + 1) % AIRCRAFT.length : index;
    if (i < 0 || i >= AIRCRAFT.length) return;
    this.plane.setSpec(AIRCRAFT[i]);
    this.camera.snapNextUpdate();
  }

  // -- City Run planes ----------------------------------------------------
  /** V: look at the planes on sale. The level waits meanwhile. */
  toggleHangar(): void {
    if (this.levelIndex === null) {
      this.notify('The hangar is in City Run - press L');
      return;
    }
    this.hangarOpen = !this.hangarOpen;
    this.paused = this.hangarOpen;
    this.sounds.pause(this.paused);
  }

  /** Fly an owned airliner, or buy one while the hangar is open. A change restarts the level. */
  private selectCityPlane(index: number | 'next'): void {
    const { hangar } = this;
    if (index === 'next') {
      const owned = [...hangar.owned].sort((a, b) => a - b);
      index = owned[(owned.indexOf(hangar.selected) + 1) % owned.length];
      if (index === hangar.selected) {
        this.notify('Press V to buy more planes');
        return;
      }
    }
    const plane = CITY_FLEET[index];
    if (!plane) return;
    if (!hangar.owned.includes(index)) {
      if (!this.hangarOpen) {
        this.notify('You do not own that plane - press V for the hangar');
        return;
      }
      if (hangar.coins < plane.price) {
        this.notify(`${plane.spec.name} costs ${plane.price} coins - you have ${hangar.coins}`);
        return;
      }
      hangar.coins -= plane.price;
      hangar.owned.push(index);
      this.notify(`Bought the ${plane.spec.name}!`);
    }
    hangar.selected = index;
    this.progress.saveHangar?.(hangar);
    this.plane.setSpec(plane.spec);
    this.restart();
  }

  get hangarState() {
    if (!this.hangarOpen) return null;
    const { coins, owned, selected } = this.hangar;
    return {
      coins,
      planes: CITY_FLEET.map((p, i) => ({
        name: p.spec.name, blurb: p.blurb, price: p.price, owned: owned.includes(i), selected: i === selected,
      })),
    };
  }

  toggleGear(): void {
    if (this.status !== null) return;
    if (!this.plane.toggleGear()) this.notify("Can't raise the landing gear on the ground");
  }

  togglePause(): void {
    this.hangarOpen = false;
    this.paused = !this.paused;
    this.sounds.pause(this.paused);
  }

  /** Restart: replay the level, carry on from a safe landing, or else start over. */
  restart(): void {
    this.hangarOpen = false;
    this.levelTime = 0;
    this.levelDone = false;
    this.takenCoins = new Set();
    this.wrecked = null;
    this.combat = this.newCombat();
    if (this.levelIndex !== null) {
      this.plane.startAt(LEVELS[this.levelIndex].start);
    } else if (this.landedAt && this.status && this.status.text.startsWith('Landed')) {
      this.plane.resetAt(this.landedAt.pos, this.landedAt.yaw);
    } else {
      this.plane.reset();
    }
    this.camera.snapNextUpdate();
    this.status = null;
    this.explosion = null;
    this.wingPieces = [];
    this.crashInWater = false;
    this.sounds.stop();
    this.paused = false;
  }

  // -- the frame ----------------------------------------------------------
  update(dt: number, input: Controls): void {
    const { plane, world, sounds } = this;
    if (this.status === null && !this.paused) {
      const prevPos = plane.pos;
      plane.update(dt, input.pitch, input.roll, input.throttle, input.brake);
      if (this.levelIndex !== null) {
        this.levelTime += dt;
        this.practised.roll ||= Math.abs(plane.roll) > 0.25;
        this.practised.pitch ||= Math.abs(plane.pitch) > 0.08;
        this.collectCoins(prevPos);
      }

      const hits = world.hitIndices(plane, prevPos);
      let outcome = hits.size ? plane.collisionResult(hits) : null;
      if (outcome && outcome !== 'crash') { // clipped a wing: it breaks off
        const velocity = plane.basis[0].map((c) => c * plane.speed) as unknown as Vec3;
        const broken = new Piece(plane.loseWing(outcome.wing), plane.pos, velocity, new Rng(), 0.35, 0.9,
          { drag: 1.0, burn: false, waterAt: (x, z) => world.waterAt(x, z) });
        broken.spin = broken.spin.map((c) => c * 2) as unknown as Vec3;
        this.wingPieces.push(broken);
        sounds.wingSnap();
        outcome = null;
      }
      const inWater = world.waterAt(plane.pos[0], plane.pos[2]);
      const touching = plane.onGround || plane.altitude <= plane.spec.groundClearance;
      if (outcome === 'crash') {
        this.status = { text: 'CRASHED!', color: RED };
      } else if (inWater && touching) {
        this.status = { text: 'CRASHED - hit the water!', color: RED };
        this.crashInWater = true;
      } else if (this.levelIndex !== null && touching) {
        this.levelTouchdown();
      } else if (!plane.onGround && plane.altitude <= plane.spec.groundClearance) {
        this.status = landingStatus(plane);
        if (!this.status.text.startsWith('CRASHED')) {
          plane.pos = [plane.pos[0], plane.spec.groundClearance, plane.pos[2]];
          this.landedAt = { pos: plane.pos, yaw: plane.yaw };
          sounds.touchdown(-plane.verticalSpeed);
        }
      }
      if (this.status === null) this.checkTraffic(prevPos, dt);
      if (this.status === null) this.shoot(dt, input.fire ?? false, input.missile ?? false);
      if (this.status === null) this.checkBounds();
    }

    if (this.explosion === null && this.status && this.status.text.startsWith('CRASHED')) {
      const velocity = plane.basis[0].map((c) => c * plane.speed) as unknown as Vec3;
      this.explosion = new Explosion(plane.pos, velocity, {
        scale: plane.spec.boundingRadius / 5.5,
        polys: plane.worldPolys(false),
        intensity: clamp(plane.speed / 60, 0.35, 1.3),
        water: this.crashInWater,
        waterAt: (x, z) => world.waterAt(x, z),
        waterColor: world.map.shallow,
      });
      sounds.crash(plane.speed / 60, this.crashInWater);
      this.viewIndex = 0; // watch it from outside, in 3rd person
      this.camera.snapNextUpdate();
    }
    if (!this.paused) {
      for (const piece of this.wingPieces) piece.update(dt);
      if (this.explosion) {
        this.explosion.update(dt);
        // fire roars while the wreck burns hard, then dies down as it smoulders
        const e = this.explosion;
        const rampIn = Math.min(e.age / 0.6, 1);
        const burnDown = e.age < LINGER ? 1 : Math.max(0, (SMOULDER - e.age) / (SMOULDER - LINGER));
        sounds.fireLevel(rampIn * (0.25 + 0.75 * burnDown));
      }
    }

    if (this.tutorial && this.levelIndex === null && !this.paused) {
      this.tutorial.update(plane, this.status);
      if (this.tutorial.finished) this.endTutorial('Tutorial complete!');
    }

    const quiet = this.paused || this.status !== null;
    sounds.engine(plane.spec.engine, plane.throttle, dt, quiet);
    sounds.gear(plane.gear, dt, quiet);
    sounds.wheels(plane.wheelsRolling, plane.speed, dt, quiet);
    sounds.afterburner(quiet ? 0 : plane.spec.exhaustPower(plane.throttle), dt);

    // After a crash the camera drifts back so the whole explosion is in view.
    const back = this.explosion ? 1 + 3 * Math.min(1, this.explosion.age / 1.5) : 1;
    this.camera.follow(plane, this.view, this.paused ? 0 : dt, back);
  }

  /** The camera jolt from a blast (zero otherwise). */
  shake(): Vec3 {
    return this.explosion && !this.paused ? this.explosion.cameraShake() : [0, 0, 0];
  }
}
