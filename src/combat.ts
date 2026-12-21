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

export const MISSILES = 4; // per level
const MISSILE_INTERVAL = 0.8; // s between launches while X is held
const MISSILE_DROP = 0.25; // s a missile falls clear of the wing before its motor lights
const MISSILE_ACCEL = 220; // m/s² once the motor is lit
const MISSILE_TOP_SPEED = 300; // m/s
const MISSILE_TURN = 2.2; // rad/s the fins can steer it
const MISSILE_LIFE = 6; // s before it blows up on its own
export const MISSILE_HIT_RADIUS = 9;
/** How far off the line of sight (radians) and how far away an enemy can be locked on to. */
const LOCK_ANGLE = 0.2, LOCK_RANGE = 1500;
export const SMOKE_TIME = 1.6; // s a puff of missile smoke lasts
const SMOKE_EVERY = 0.02; // s between puffs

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

/** A missile in flight, steering after `target` (an enemy's id) if it was locked on at launch. */
export interface Missile {
  pos: Vec3;
  velocity: Vec3;
  target: number | null;
  age: number;
}

/** One puff of a missile's smoke trail. */
export interface Puff {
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
  /** Where the missiles hang (under the wings); with none, they drop from under the nose. */
  playerPylons?: readonly Vec3[];
  firing: boolean;
  /** The missile key is held. */
  launching?: boolean;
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
  launched?: boolean; // a missile left the rail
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

/**
 * The enemy a missile would lock on to: the one closest to the line of sight from the eye through
 * the crosshair, within LOCK_ANGLE of it and LOCK_RANGE of the eye; or null.
 */
export function lockOn(eye: Vec3, sight: Vec3, enemies: readonly Traffic[]): Traffic | null {
  const ray = normalize(sub(sight, eye));
  let best: Traffic | null = null, bestAngle = LOCK_ANGLE;
  for (const e of enemies) {
    const to = sub(e.pos, eye), d = length(to);
    if (d === 0 || d > LOCK_RANGE) continue;
    const angle = Math.acos(Math.min(1, dot(to, ray) / d));
    if (angle < bestAngle) [best, bestAngle] = [e, angle];
  }
  return best;
}

/** Turn unit vector `from` toward unit vector `to` by at most `max` radians. */
function turnToward(from: Vec3, to: Vec3, max: number): Vec3 {
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(from, to))));
  if (angle <= max) return to;
  const t = max / angle; // close enough to a rotation for small steps
  return normalize(add(scale(from, 1 - t), scale(to, t)));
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
  missiles: Missile[] = [];
  smoke: Puff[] = [];
  missilesLeft = MISSILES;
  hull = HULL;
  /** Ids of the enemy fighters shot down. */
  readonly downed = new Set<number>();
  private readonly damage = new Map<number, number>();
  private readonly reload = new Map<number, number>();
  private cooldown = 0;
  /** Which gun fires next: they take turns. */
  private nextGun = 0;
  private readonly enemyGun = new Map<number, number>();
  private missileCooldown = 0;
  private nextPylon = 0;
  private smokeClock = 0;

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

    this.missileCooldown -= dt;
    if (scene.launching && this.missileCooldown <= 0 && this.missilesLeft > 0) {
      this.missileCooldown = MISSILE_INTERVAL;
      this.missilesLeft--;
      const pylons = scene.playerPylons ?? [];
      const pos = pylons.length ? pylons[this.nextPylon++ % pylons.length] : add(playerPos, [0, -1, 0]);
      const target = scene.sightFrom && scene.sightTo ? lockOn(scene.sightFrom, scene.sightTo, enemies) : null;
      this.missiles.push({ pos, velocity: scale(playerForward, scene.playerSpeed), target: target?.id ?? null, age: 0 });
      events.launched = true;
    }
    this.flyMissiles(dt, scene, enemies, events);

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

  /** Steer, move and blow up the missiles, and age their smoke. */
  private flyMissiles(dt: number, scene: Scene, enemies: readonly Traffic[], events: Events): void {
    for (const puff of this.smoke) puff.age += dt;
    this.smoke = this.smoke.filter((p) => p.age < SMOKE_TIME);
    this.smokeClock += dt;
    const puffNow = this.smokeClock >= SMOKE_EVERY;
    if (puffNow) this.smokeClock = 0;
    this.missiles = this.missiles.filter((m) => {
      const prev = m.pos;
      m.age += dt;
      let speed = length(m.velocity);
      let dir = speed > 0 ? normalize(m.velocity) : scene.playerForward;
      if (m.age < MISSILE_DROP) {
        m.velocity = add(m.velocity, [0, -9.8 * dt, 0]); // falling clear of the wing
      } else {
        speed = Math.min(MISSILE_TOP_SPEED, speed + MISSILE_ACCEL * dt);
        const target = enemies.find((e) => e.id === m.target && !this.downed.has(e.id));
        if (target) dir = turnToward(dir, normalize(sub(target.pos, m.pos)), MISSILE_TURN * dt);
        m.velocity = scale(dir, speed);
        if (puffNow) this.smoke.push({ pos: m.pos, age: 0 });
      }
      m.pos = add(m.pos, scale(m.velocity, dt));
      const hit = enemies.find((e) => !this.downed.has(e.id) && segmentDistance(e.pos, prev, m.pos) < MISSILE_HIT_RADIUS);
      if (hit) {
        this.downed.add(hit.id);
        this.blasts.push({ pos: hit.pos, age: 0 });
        events.killed = true;
        return false;
      }
      if (m.age > MISSILE_LIFE || m.pos[1] <= 0 || scene.solid(m.pos)) {
        this.blasts.push({ pos: m.pos, age: 0 });
        return false;
      }
      return true;
    });
  }
}
