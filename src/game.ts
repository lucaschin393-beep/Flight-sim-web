/** Game state and the per-frame rules: flying, landing, crashing, wings, maps. No DOM or WebGL here. */
import { AIRCRAFT } from './aircraft';
import { FIRST_PERSON, GameCamera, VIEWS } from './camera';
import * as cfg from './config';
import { Explosion, LINGER, Piece, SMOULDER } from './explosion';
import type { LevelState, Status } from './hud';
import { CityWorld, LEVELS } from './levels';
import { MAPS } from './maps';
import { Plane } from './plane';
import { Rng } from './rng';
import type { Sounds } from './sound';
import { clamp } from './vec';
import type { Vec3 } from './vec';
import { World } from './world';

export interface Controls {
  pitch: number; // +1 nose up
  roll: number; // +1 bank right
  throttle: number; // +1 more
  brake: boolean;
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
  private nextUnbeaten = 0;
  private crashInWater = false;
  private landedAt: { pos: Vec3; yaw: number } | null = null;

  constructor(private readonly sounds: Sounds, private readonly notify: (text: string, seconds?: number) => void) {}

  get view() {
    return VIEWS[this.viewIndex];
  }

  get firstPerson(): boolean {
    return this.view === FIRST_PERSON;
  }

  // -- player commands ----------------------------------------------------
  /** Load another map and start again at its runway (the aircraft type is kept). */
  switchMap(index: number): void {
    this.mapIndex = ((index % MAPS.length) + MAPS.length) % MAPS.length;
    this.world = new World(undefined, MAPS[this.mapIndex]);
    this.levelIndex = null;
    this.landedAt = null;
    this.restart();
    this.notify(`Map: ${this.world.map.name}`);
  }

  // -- City Run -----------------------------------------------------------
  startLevel(index: number): void {
    this.levelIndex = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
    this.world = new CityWorld(LEVELS[this.levelIndex]);
    this.landedAt = null;
    this.restart();
    this.notify(`Level ${this.levelIndex + 1}: fly to ${LEVELS[this.levelIndex].destination}`, 4);
  }

  /** Enter City Run at the first level not yet beaten, or go back to free flight. */
  toggleCityRun(): void {
    if (this.levelIndex === null) this.startLevel(this.nextUnbeaten);
    else this.switchMap(this.mapIndex);
  }

  /** Enter after finishing a level: on to the next one. */
  nextLevel(): void {
    if (this.levelIndex !== null && this.levelDone) this.startLevel(this.levelIndex + 1);
  }

  get levelState(): LevelState | null {
    if (this.levelIndex === null) return null;
    const level = LEVELS[this.levelIndex], [x, y, z] = this.plane.pos;
    return {
      number: this.levelIndex + 1, count: LEVELS.length, name: level.name, destination: level.destination,
      time: this.levelTime, distance: level.goal[2] - z, offset: level.goal[0] - x, climb: level.goal[1] - y,
      edge: level.halfWidth - Math.abs(x), headroom: level.ceiling - y,
    };
  }

  /** Did this frame's movement finish or fail the level? */
  private checkLevel(prev: Vec3): void {
    if (this.levelIndex === null) return;
    const level = LEVELS[this.levelIndex], pos = this.plane.pos;
    const [gx, gy, gz] = level.goal;
    const retry = 'Press R to try again';
    if (prev[2] < gz && pos[2] >= gz) {
      const t = (gz - prev[2]) / (pos[2] - prev[2]);
      const miss = Math.hypot(prev[0] + (pos[0] - prev[0]) * t - gx, prev[1] + (pos[1] - prev[1]) * t - gy);
      if (miss <= level.goalRadius) {
        const last = this.levelIndex === LEVELS.length - 1;
        this.levelDone = true;
        this.nextUnbeaten = (this.levelIndex + 1) % LEVELS.length;
        this.status = {
          text: last ? 'All levels complete!' : `Reached ${level.destination}!`, color: GREEN,
          hint: `${this.levelTime.toFixed(1)} s  -  Enter for ${last ? 'level 1' : 'the next level'}, R to replay`,
        };
      } else {
        this.status = { text: 'Missed the destination!', color: RED, hint: retry };
      }
    } else if (Math.abs(pos[0]) > level.halfWidth || pos[1] > level.ceiling || pos[2] < level.start[2] - 200) {
      this.status = { text: 'Out of the flight zone!', color: RED, hint: retry };
    }
  }

  cycleView(): void {
    this.viewIndex = (this.viewIndex + 1) % VIEWS.length;
    this.camera.snapNextUpdate();
  }

  selectAircraft(index: number | 'next'): void {
    if (this.status !== null) return;
    const i = index === 'next' ? (AIRCRAFT.indexOf(this.plane.spec) + 1) % AIRCRAFT.length : index;
    if (i < 0 || i >= AIRCRAFT.length) return;
    this.plane.setSpec(AIRCRAFT[i]);
    this.camera.snapNextUpdate();
  }

  toggleGear(): void {
    if (this.status !== null) return;
    if (!this.plane.toggleGear()) this.notify("Can't raise the landing gear on the ground");
  }

  togglePause(): void {
    this.paused = !this.paused;
    this.sounds.pause(this.paused);
  }

  /** Restart: replay the level, carry on from a safe landing, or else start over. */
  restart(): void {
    this.levelTime = 0;
    this.levelDone = false;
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
      if (this.levelIndex !== null) this.levelTime += dt;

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
        this.status = { text: 'CRASHED!', color: RED };
      } else if (!plane.onGround && plane.altitude <= plane.spec.groundClearance) {
        this.status = landingStatus(plane);
        if (!this.status.text.startsWith('CRASHED')) {
          plane.pos = [plane.pos[0], plane.spec.groundClearance, plane.pos[2]];
          this.landedAt = { pos: plane.pos, yaw: plane.yaw };
          sounds.touchdown(-plane.verticalSpeed);
        }
      }
      if (this.status === null) this.checkLevel(prevPos);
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
