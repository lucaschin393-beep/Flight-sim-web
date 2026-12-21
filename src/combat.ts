/** Dogfighting in Worlds 2 and 3: your guns, the enemy fighters' guns and who has been hit. No DOM or WebGL. */
import { gunPositions, TRAFFIC_SPEED } from './traffic';
import type { Traffic } from './traffic';
import { add, dist, dot, length, normalize, scale, sub } from './vec';
import type { Vec3 } from './vec';

export const HULL = 5; // hits you can take
export const ENEMY_HULL = 3;
const GUN_INTERVAL = 0.15; // s between your shots
const GUN_SPEED = 700; // m/s, on top of the plane's own speed: fast, so there is little need to lead
const ENEMY_BULLET_SPEED = 130;
const ENEMY_RANGE = [70, 500] as const; // metres ahead of you within which they open fire
export const ENEMY_HIT_RADIUS = 7; // how close your bullet must pass an enemy
/** How close an enemy bullet must pass the centre of your plane to hit it. */
export const playerHitRadius = (boundingRadius: number): number => boundingRadius / 2 + 1;
/** How far ahead of the nose the crosshair is drawn: your bullets pass through that point. */
export const AIM_DISTANCE = 400;
const LIFE = 1.2; // s one of your bullets flies
const ENEMY_LIFE = 4; // s an enemy bullet flies (they are slower)
export const BLAST_TIME = 0.7;
export const FLASH_TIME = 0.06; // s a muzzle flash lasts

export interface Bullet {
  pos: Vec3;
  velocity: Vec3;
  mine: boolean;
  age: number;
}

export interface Blast {
  pos: Vec3;
  age: number;
}

/** The flash at a gun's muzzle as it fires; it moves on with the plane that fired. */
export interface Flash {
  pos: Vec3;
  velocity: Vec3;
  mine: boolean;
  age: number;
}

/** What the shooting needs to know about this frame. */
export interface Scene {
  playerPos: Vec3;
  playerForward: Vec3;
  playerSpeed: number;
  playerRadius: number;
  /** Where your guns' muzzles are now; with none, bullets leave from the nose. */
  playerGuns?: readonly Vec3[];
  firing: boolean;
  /** The eye looking through the crosshair, and the point the crosshair marks (see aimAt). */
  sightFrom?: Vec3;
  sightTo?: Vec3;
  traffic: readonly Traffic[];
  solid(p: Vec3): boolean; // inside a building?
}

/** Sound cues from one frame. */
export interface Events {
  fired: boolean;
  hit: boolean; // you were hit
  killed: boolean;
}

/**
 * Where your guns should send a bullet: the nearest enemy that sits under the crosshair (within its
 * hit radius of the line of sight from the eye through the crosshair), or else the crosshair's own
 * point. Aiming down the line of sight like this, rather than straight off the nose, means what you
 * see under the crosshair is what you hit, even though the camera sits behind and above the guns.
 */
export function aimAt(eye: Vec3, sight: Vec3, enemies: readonly Traffic[]): Vec3 {
  const ray = normalize(sub(sight, eye));
  let best: Vec3 = sight, bestAlong = Infinity;
  for (const e of enemies) {
    const along = dot(sub(e.pos, eye), ray);
    if (along <= 0 || along >= bestAlong) continue;
    if (dist(e.pos, add(eye, scale(ray, along))) < ENEMY_HIT_RADIUS) [best, bestAlong] = [e.pos, along];
  }
  return best;
}

/** Closest distance from `p` to the segment a-b. */
function segmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a), lenSq = dot(ab, ab);
  const t = lenSq > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / lenSq)) : 0;
  return dist(p, add(a, scale(ab, t)));
}

export class Combat {
  bullets: Bullet[] = [];
  blasts: Blast[] = [];
  flashes: Flash[] = [];
  hull = HULL;
  /** Ids of the enemy fighters shot down. */
  readonly downed = new Set<number>();
  private readonly damage = new Map<number, number>();
  private readonly reload = new Map<number, number>();
  private cooldown = 0;
  /** Which gun fires next: they take turns. */
  private nextGun = 0;
  private readonly enemyGun = new Map<number, number>();

  /** `enemyInterval`: seconds between an enemy's shots. */
  constructor(private readonly enemyInterval = 0.9) {}

  update(dt: number, scene: Scene): Events {
    const events: Events = { fired: false, hit: false, killed: false };
    const enemies = scene.traffic.filter((t) => t.enemy && !this.downed.has(t.id));
    const { playerPos, playerForward } = scene;

    this.cooldown -= dt;
    if (scene.firing && this.cooldown <= 0) {
      this.cooldown = GUN_INTERVAL;
      const guns = scene.playerGuns ?? [];
      const pos = guns.length ? guns[this.nextGun++ % guns.length] : add(playerPos, scale(playerForward, scene.playerRadius));
      const speed = GUN_SPEED + scene.playerSpeed;
      // Straight at what the crosshair is over (no homing: a bullet never changes course).
      const target = scene.sightFrom && scene.sightTo ? aimAt(scene.sightFrom, scene.sightTo, enemies) : null;
      const toward = target ? normalize(sub(target, pos)) : playerForward;
      // Never fire backwards or far off the nose, whatever the camera is doing.
      const aim = dot(toward, playerForward) > 0.9 ? toward : playerForward;
      this.bullets.push({ pos, velocity: scale(aim, speed), mine: true, age: 0 });
      this.flashes.push({ pos, velocity: scale(playerForward, scene.playerSpeed), mine: true, age: 0 });
      events.fired = true;
    }

    for (const e of enemies) {
      const ahead = e.pos[2] - playerPos[2];
      const wait = (this.reload.get(e.id) ?? 0) - dt;
      if (wait > 0 || ahead < ENEMY_RANGE[0] || ahead > ENEMY_RANGE[1]) {
        this.reload.set(e.id, wait);
        continue;
      }
      this.reload.set(e.id, this.enemyInterval);
      // Aimed at where you are now, so changing course dodges it.
      const shot = this.enemyGun.get(e.id) ?? 0;
      this.enemyGun.set(e.id, shot + 1);
      const guns = gunPositions(e), muzzle = guns[shot % guns.length];
      const to = sub(playerPos, muzzle);
      if (length(to) === 0) continue;
      this.bullets.push({ pos: muzzle, velocity: scale(normalize(to), ENEMY_BULLET_SPEED), mine: false, age: 0 });
      this.flashes.push({ pos: muzzle, velocity: scale(e.heading, TRAFFIC_SPEED), mine: false, age: 0 });
    }

    const playerStep = scale(playerForward, scene.playerSpeed * dt);
    this.bullets = this.bullets.filter((b) => {
      const prev = b.pos;
      b.pos = add(b.pos, scale(b.velocity, dt));
      b.age += dt;
      if (b.mine) {
        const enemy = enemies.find((e) => !this.downed.has(e.id) && segmentDistance(e.pos, prev, b.pos) < ENEMY_HIT_RADIUS);
        if (enemy) {
          const damage = (this.damage.get(enemy.id) ?? 0) + 1;
          this.damage.set(enemy.id, damage);
          if (damage >= ENEMY_HULL) {
            this.downed.add(enemy.id);
            this.blasts.push({ pos: enemy.pos, age: 0 });
            events.killed = true;
          }
          return false;
        }
      } else {
        // Measure in your frame of reference, as you are moving too.
        const from = add(prev, playerStep);
        if (segmentDistance(playerPos, from, b.pos) < playerHitRadius(scene.playerRadius)) {
          this.hull = Math.max(0, this.hull - 1);
          events.hit = true;
          return false;
        }
      }
      return b.age < (b.mine ? LIFE : ENEMY_LIFE) && b.pos[1] > 0 && !scene.solid(b.pos);
    });

    for (const f of this.flashes) {
      f.age += dt;
      f.pos = add(f.pos, scale(f.velocity, dt));
    }
    this.flashes = this.flashes.filter((f) => f.age < FLASH_TIME);
    for (const blast of this.blasts) blast.age += dt;
    this.blasts = this.blasts.filter((b) => b.age < BLAST_TIME);
    return events;
  }
}
