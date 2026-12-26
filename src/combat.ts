/** Dogfighting in Worlds 2 and 3: your guns, the enemy fighters' guns and who has been hit. No DOM or WebGL. */
import { BATTERY_ID } from './flak';
import { Rng } from './rng';
import { gunPositions, TRAFFIC_SPEED } from './traffic';
import type { Traffic, TrafficKind } from './traffic';
import { add, dist, dot, length, normalize, scale, sub } from './vec';
import type { Vec3 } from './vec';

export const HULL = 5; // hits you can take
export const ENEMY_HULL = 3;
const GUN_INTERVAL = 0.15; // s between your shots
const GUN_SPEED = 700; // m/s, on top of the plane's own speed: fast, so there is little need to lead
const ENEMY_BULLET_SPEED = 130;
export const ENEMY_HIT_RADIUS = 7; // how close your bullet must pass an enemy fighter

/**
 * How each kind of enemy fights. hull: bullet hits it takes. radius: how close a bullet must pass.
 * interval: seconds between shots (null: the level's fighter rate). range: metres ahead of you it
 * fires within. spread: how far off (radians) each round may stray. burst: every gun fires at once.
 */
interface EnemyKind {
  hull: number;
  radius: number;
  interval: number | null;
  range: readonly [number, number];
  bulletSpeed: number;
  spread: number;
  burst: boolean;
  missiles?: boolean; // fires homing missiles instead of bullets
}
export const ENEMY_KINDS: Record<Exclude<TrafficKind, 'airliner'>, EnemyKind> = {
  fighter: { hull: ENEMY_HULL, radius: ENEMY_HIT_RADIUS, interval: null, range: [70, 500], bulletSpeed: 130, spread: 0, burst: false },
  gunship: { hull: 8, radius: 12, interval: 1.5, range: [80, 550], bulletSpeed: 140, spread: 0.05, burst: true },
  interceptor: { hull: 3, radius: 7, interval: 6, range: [220, 800], bulletSpeed: 0, spread: 0, burst: false, missiles: true },
  drone: { hull: 1, radius: 4, interval: 1.3, range: [60, 300], bulletSpeed: 150, spread: 0.07, burst: false },
};

const ENEMY_MISSILE_TOP_SPEED = 150; // m/s: slower than yours, and...
const ENEMY_MISSILE_TURN = 0.6; // rad/s: ...it turns slowly, so a late hard turn makes it overshoot
const ENEMY_MISSILE_LIFE = 6;
export const MISSILE_WARNING_RANGE = 900; // metres an incoming missile is warned of
const SHOOT_DOWN_RADIUS = 4; // how close your bullet must pass an enemy missile
export const COIN_HIT_RADIUS = 6; // how close your bullet must pass a gold coin to collect it
/** Ids given to coins when the crosshair looks for something to aim at. */
const COIN_ID = 5000;
/** How close an enemy bullet must pass the centre of your plane to hit it. */
export const playerHitRadius = (boundingRadius: number): number => boundingRadius * 0.6 + 1;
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

export const BATTERY_HULL = 4; // bullet hits an anti-aircraft gun takes
export const BATTERY_HIT_RADIUS = 6;
const FLAK_RANGE = [120, 800] as const; // metres from a gun to you within which it fires
const FLAK_SPEED = 260; // m/s
const FLAK_SPREAD = 20; // metres a shell's burst can be off where it was aimed
export const FLAK_RADIUS = 12; // a burst this close to you hits
export const BURST_TIME = 1.4; // s the smoke of a burst hangs in the air
const SMOKE_EVERY = 0.02; // s between puffs

export interface Bullet {
  pos: Vec3;
  velocity: Vec3;
  mine: boolean;
  age: number;
  /** What fired it, if an enemy. */
  from?: TrafficKind;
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

/** An anti-aircraft gun on the ground. `aim` is the way its barrels point. */
export interface Battery {
  id: number;
  pos: Vec3;
  aim: Vec3;
  reload: number;
}

/** A flak shell on its way up: it bursts when its fuse runs out. */
export interface Shell {
  pos: Vec3;
  velocity: Vec3;
  fuse: number;
  age: number;
}

/** A gold coin in the air. */
export interface Coin {
  index: number;
  pos: Vec3;
}

/** Something that can be shot at: an enemy plane or an anti-aircraft gun. */
export interface Target {
  id: number;
  pos: Vec3;
  kind?: TrafficKind;
}

/** How close a bullet must pass a target to hit it. */
export function hitRadius(t: Target): number {
  if (t.id >= COIN_ID) return COIN_HIT_RADIUS;
  if (t.id >= BATTERY_ID) return BATTERY_HIT_RADIUS;
  return t.kind && t.kind !== 'airliner' ? ENEMY_KINDS[t.kind].radius : ENEMY_HIT_RADIUS;
}

/** How many bullet hits a target takes. */
export function hullOf(t: Target): number {
  if (t.id >= BATTERY_ID) return BATTERY_HULL;
  return t.kind && t.kind !== 'airliner' ? ENEMY_KINDS[t.kind].hull : ENEMY_HULL;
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
  /** Gold coins still in the air, by their index in the level: your bullets collect them. */
  coins?: readonly Coin[];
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
  enemyLaunched?: boolean; // an interceptor fired one at you
  coins?: number[]; // indices of the gold coins your bullets hit
  flak?: boolean; // a flak shell burst
}

/**
 * Where your guns should send a bullet: the nearest enemy that sits under the crosshair (within its
 * hit radius of the line of sight from the eye through the crosshair), or else the crosshair's own
 * point. Aiming down the line of sight like this, rather than straight off the nose, means what you
 * see under the crosshair is what you hit, even though the camera sits behind and above the guns.
 */
export function aimAt(eye: Vec3, sight: Vec3, enemies: readonly Target[]): Vec3 {
  const ray = normalize(sub(sight, eye));
  let best: Vec3 = sight, bestAlong = Infinity;
  for (const e of enemies) {
    const along = dot(sub(e.pos, eye), ray);
    if (along <= 0 || along >= bestAlong) continue;
    if (dist(e.pos, add(eye, scale(ray, along))) < hitRadius(e)) [best, bestAlong] = [e.pos, along];
  }
  return best;
}

/**
 * The enemy a missile would lock on to: the one closest to the line of sight from the eye through
 * the crosshair, within LOCK_ANGLE of it and LOCK_RANGE of the eye; or null.
 */
export function lockOn<T extends Target>(eye: Vec3, sight: Vec3, enemies: readonly T[]): T | null {
  const ray = normalize(sub(sight, eye));
  let best: T | null = null, bestAngle = LOCK_ANGLE;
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
  /** Homing missiles the interceptors have fired at you. */
  enemyMissiles: Missile[] = [];
  smoke: Puff[] = [];
  missilesLeft = MISSILES;
  shells: Shell[] = [];
  bursts: Blast[] = [];
  /** The anti-aircraft guns, including any knocked out (see downed). */
  readonly batteries: Battery[];
  hull: number;
  /** How many times you have been hit, by what: 'flak', 'missile' or the kind of plane. */
  readonly hitsBy: Record<string, number> = {};
  /** Ids of the enemy fighters and anti-aircraft guns knocked out. */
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
  private readonly rng = new Rng(7);

  /**
   * `enemyInterval`: seconds between an enemy fighter's shots. `sites`: where the anti-aircraft
   * guns stand, each firing every `flakInterval` seconds.
   */
  constructor(private readonly enemyInterval = 0.9, sites: readonly Vec3[] = [], private readonly flakInterval = 2.2,
              readonly maxHull = HULL) {
    this.hull = maxHull;
    this.batteries = sites.map((pos, i) => ({ id: BATTERY_ID + i, pos, aim: [0, 1, 0], reload: flakInterval * (0.3 + 0.2 * i) }));
  }

  /** Anti-aircraft guns still firing. */
  get activeBatteries(): Battery[] {
    return this.batteries.filter((b) => !this.downed.has(b.id));
  }

  /** Do `amount` damage to a fighter or gun; knock it out once it has taken enough. */
  private damageTarget(target: Target, amount: number, events: Events): void {
    const damage = (this.damage.get(target.id) ?? 0) + amount;
    this.damage.set(target.id, damage);
    if (damage >= hullOf(target)) {
      this.downed.add(target.id);
      this.blasts.push({ pos: target.pos, age: 0 });
      events.killed = true;
    }
  }


  update(dt: number, scene: Scene): Events {
    const events: Events = { fired: false, hit: false, killed: false };
    const enemies = scene.traffic.filter((t) => t.enemy && !this.downed.has(t.id));
    const targets: Target[] = [...enemies, ...this.activeBatteries];
    let coins = scene.coins ?? [];
    const coinTargets: Target[] = coins.map((c) => ({ id: COIN_ID + c.index, pos: c.pos }));
    const { playerPos, playerForward } = scene;

    this.cooldown -= dt;
    if (scene.firing && this.cooldown <= 0) {
      this.cooldown = GUN_INTERVAL;
      const guns = scene.playerGuns ?? [];
      const pos = guns.length ? guns[this.nextGun++ % guns.length] : add(playerPos, scale(playerForward, scene.playerRadius));
      const speed = GUN_SPEED + scene.playerSpeed;
      // Straight at what the crosshair is over (no homing: a bullet never changes course).
      const target = scene.sightFrom && scene.sightTo ? aimAt(scene.sightFrom, scene.sightTo, [...targets, ...coinTargets]) : null;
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
      const target = scene.sightFrom && scene.sightTo ? lockOn(scene.sightFrom, scene.sightTo, targets) : null;
      this.missiles.push({ pos, velocity: scale(playerForward, scene.playerSpeed), target: target?.id ?? null, age: 0 });
      events.launched = true;
    }
    this.flyMissiles(dt, scene, targets, events);
    this.fireFlak(dt, scene, events);

    for (const e of enemies) {
      const kind = ENEMY_KINDS[e.kind === 'airliner' ? 'fighter' : e.kind];
      const ahead = e.pos[2] - playerPos[2];
      const wait = (this.reload.get(e.id) ?? 0) - dt;
      if (wait > 0 || ahead < kind.range[0] || ahead > kind.range[1]) {
        this.reload.set(e.id, wait);
        continue;
      }
      this.reload.set(e.id, kind.interval ?? this.enemyInterval);
      const shot = this.enemyGun.get(e.id) ?? 0;
      this.enemyGun.set(e.id, shot + 1);
      const guns = gunPositions(e);
      const firing = kind.burst ? guns : [guns[shot % guns.length]];
      const moving = scale(e.heading, TRAFFIC_SPEED);
      for (const muzzle of firing) {
        const to = sub(playerPos, muzzle);
        if (length(to) === 0) continue;
        if (kind.missiles) {
          this.enemyMissiles.push({ pos: muzzle, velocity: moving, target: null, age: 0 });
          events.enemyLaunched = true;
          continue;
        }
        // Aimed at where you are now (give or take the spread), so changing course dodges it.
        const r = () => this.rng.uniform(-1, 1) * kind.spread;
        const dir = normalize(add(normalize(to), [r(), r(), r()]));
        this.bullets.push({ pos: muzzle, velocity: scale(dir, kind.bulletSpeed || ENEMY_BULLET_SPEED), mine: false, age: 0, from: e.kind });
        this.flashes.push({ pos: muzzle, velocity: moving, mine: false, age: 0 });
      }
    }
    this.flyEnemyMissiles(dt, scene, events);

    const playerStep = scale(playerForward, scene.playerSpeed * dt);
    this.bullets = this.bullets.filter((b) => {
      const prev = b.pos;
      b.pos = add(b.pos, scale(b.velocity, dt));
      b.age += dt;
      if (b.mine) {
        const target = targets.find((t) => !this.downed.has(t.id) && segmentDistance(t.pos, prev, b.pos) < hitRadius(t));
        if (target) {
          this.damageTarget(target, 1, events);
          return false;
        }
        // A gold coin: collected, and the bullet flies on.
        const coin = coins.find((c) => segmentDistance(c.pos, prev, b.pos) < COIN_HIT_RADIUS);
        if (coin) {
          coins = coins.filter((c) => c !== coin);
          (events.coins ??= []).push(coin.index);
          this.flashes.push({ pos: coin.pos, velocity: [0, 0, 0], mine: true, age: 0 });
        }
        // Your bullets can shoot an incoming missile down.
        const missile = this.enemyMissiles.find((m) => segmentDistance(m.pos, prev, b.pos) < SHOOT_DOWN_RADIUS);
        if (missile) {
          this.enemyMissiles = this.enemyMissiles.filter((m) => m !== missile);
          this.blasts.push({ pos: missile.pos, age: 0 });
          return false;
        }
      } else {
        // Measure in your frame of reference, as you are moving too.
        const from = add(prev, playerStep);
        if (segmentDistance(playerPos, from, b.pos) < playerHitRadius(scene.playerRadius)) {
          this.takeHit(b.from ?? 'fighter');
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

  /**
   * The anti-aircraft guns: each one tracks you and, while you are in range, fires a shell timed to
   * burst where you will be if you fly straight on (give or take FLAK_SPREAD). A burst close
   * enough to you is a hit. So turning or climbing makes the shells miss.
   */
  private fireFlak(dt: number, scene: Scene, events: Events): void {
    const { playerPos } = scene;
    const playerVelocity = scale(scene.playerForward, scene.playerSpeed);
    for (const b of this.activeBatteries) {
      const to = sub(playerPos, b.pos), d = length(to);
      if (d > 0) b.aim = normalize(to);
      b.reload -= dt;
      if (b.reload > 0 || d < FLAK_RANGE[0] || d > FLAK_RANGE[1]) continue;
      b.reload = this.flakInterval;
      // Lead the target: where will you be when a shell gets there?
      let t = d / FLAK_SPEED;
      for (let i = 0; i < 3; i++) t = dist(add(playerPos, scale(playerVelocity, t)), b.pos) / FLAK_SPEED;
      const r = () => this.rng.uniform(-1, 1) * FLAK_SPREAD;
      const aimPoint = add(add(playerPos, scale(playerVelocity, t)), [r(), r(), r()]);
      const fuse = dist(aimPoint, b.pos) / FLAK_SPEED;
      this.shells.push({ pos: b.pos, velocity: scale(normalize(sub(aimPoint, b.pos)), FLAK_SPEED), fuse, age: 0 });
    }
    for (const burst of this.bursts) burst.age += dt;
    this.bursts = this.bursts.filter((b) => b.age < BURST_TIME);
    this.shells = this.shells.filter((s) => {
      s.age += dt;
      s.pos = add(s.pos, scale(s.velocity, dt));
      if (s.age < s.fuse) return !scene.solid(s.pos);
      this.bursts.push({ pos: s.pos, age: 0 });
      events.flak = true;
      if (dist(s.pos, playerPos) < FLAK_RADIUS) {
        this.takeHit('flak');
        events.hit = true;
      }
      return false;
    });
  }

  /**
   * The interceptors' missiles: they drop clear, then chase you, but turn slowly. A hit costs one
   * hull point. They blow up on the ground, on a tower, or when their motor burns out.
   */
  private flyEnemyMissiles(dt: number, scene: Scene, events: Events): void {
    const { playerPos } = scene;
    const playerStep = scale(scene.playerForward, scene.playerSpeed * dt);
    this.enemyMissiles = this.enemyMissiles.filter((m) => {
      const prev = m.pos;
      m.age += dt;
      let speed = length(m.velocity);
      let dir = speed > 0 ? normalize(m.velocity) : [0, 0, -1] as Vec3;
      if (m.age < MISSILE_DROP) {
        m.velocity = add(m.velocity, [0, -9.8 * dt, 0]);
      } else {
        speed = Math.min(ENEMY_MISSILE_TOP_SPEED, speed + MISSILE_ACCEL * dt);
        dir = turnToward(dir, normalize(sub(playerPos, m.pos)), ENEMY_MISSILE_TURN * dt);
        m.velocity = scale(dir, speed);
        if (this.smokeClock === 0) this.smoke.push({ pos: m.pos, age: 0 });
      }
      m.pos = add(m.pos, scale(m.velocity, dt));
      if (segmentDistance(playerPos, add(prev, playerStep), m.pos) < playerHitRadius(scene.playerRadius)) {
        this.takeHit('missile');
        this.blasts.push({ pos: m.pos, age: 0 });
        events.hit = true;
        return false;
      }
      if (m.age > ENEMY_MISSILE_LIFE || m.pos[1] <= 0 || scene.solid(m.pos)) {
        this.blasts.push({ pos: m.pos, age: 0 });
        return false;
      }
      return true;
    });
  }

  private takeHit(from: string): void {
    this.hull = Math.max(0, this.hull - 1);
    this.hitsBy[from] = (this.hitsBy[from] ?? 0) + 1;
  }

  /** The nearest missile coming for you, in metres, or null. */
  incomingMissile(playerPos: Vec3): number | null {
    const d = this.enemyMissiles.map((m) => dist(m.pos, playerPos)).filter((x) => x < MISSILE_WARNING_RANGE);
    return d.length ? Math.min(...d) : null;
  }

  /** Steer, move and blow up the missiles, and age their smoke. */
  private flyMissiles(dt: number, scene: Scene, targets: readonly Target[], events: Events): void {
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
        const target = targets.find((e) => e.id === m.target && !this.downed.has(e.id));
        if (target) dir = turnToward(dir, normalize(sub(target.pos, m.pos)), MISSILE_TURN * dt);
        m.velocity = scale(dir, speed);
        if (puffNow) this.smoke.push({ pos: m.pos, age: 0 });
      }
      m.pos = add(m.pos, scale(m.velocity, dt));
      const hit = targets.find((e) => !this.downed.has(e.id) && segmentDistance(e.pos, prev, m.pos) < MISSILE_HIT_RADIUS);
      if (hit) {
        this.damageTarget(hit, Infinity, events); // one missile destroys whatever it hits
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
