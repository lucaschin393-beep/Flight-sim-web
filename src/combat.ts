/** World 2's dogfighting: your guns, the enemy fighters' guns and who has been hit. No DOM or WebGL. */
import type { Traffic } from './traffic';
import { add, dist, dot, length, normalize, scale, sub } from './vec';
import type { Vec3 } from './vec';

export const HULL = 5; // hits you can take
export const ENEMY_HULL = 3;
const GUN_INTERVAL = 0.15; // s between your shots
const GUN_SPEED = 320; // m/s, on top of the plane's own speed
const ENEMY_BULLET_SPEED = 130;
const ENEMY_RANGE = [70, 500] as const; // metres ahead of you within which they open fire
const ENEMY_HIT_RADIUS = 7; // how close your bullet must pass an enemy
const cone = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
const AIM_ASSIST = cone(4); // your shots home in on an enemy this close to the nose
const SCOPE_ASSIST = cone(12); // ...and this close when you are looking through the scope

/** Is `target` within the lock cone of a gun pointing along `forward` from `from`? */
export function lockedOn(from: Vec3, forward: Vec3, target: Vec3, scoped: boolean): boolean {
  return dot(normalize(sub(target, from)), forward) > (scoped ? SCOPE_ASSIST : AIM_ASSIST);
}
const LIFE = 2.5; // s a bullet flies
export const BLAST_TIME = 0.7;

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

/** What the shooting needs to know about this frame. */
export interface Scene {
  playerPos: Vec3;
  playerForward: Vec3;
  playerSpeed: number;
  playerRadius: number;
  firing: boolean;
  scoped: boolean;
  traffic: readonly Traffic[];
  solid(p: Vec3): boolean; // inside a building?
}

/** Sound cues from one frame. */
export interface Events {
  fired: boolean;
  hit: boolean; // you were hit
  killed: boolean;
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
  hull = HULL;
  /** Ids of the enemy fighters shot down. */
  readonly downed = new Set<number>();
  private readonly damage = new Map<number, number>();
  private readonly reload = new Map<number, number>();
  private cooldown = 0;

  /** `enemyInterval`: seconds between an enemy's shots. */
  constructor(private readonly enemyInterval = 0.9) {}

  update(dt: number, scene: Scene): Events {
    const events: Events = { fired: false, hit: false, killed: false };
    const enemies = scene.traffic.filter((t) => t.enemy && !this.downed.has(t.id));
    const { playerPos, playerForward } = scene;

    this.cooldown -= dt;
    if (scene.firing && this.cooldown <= 0) {
      this.cooldown = GUN_INTERVAL;
      const pos = add(playerPos, scale(playerForward, scene.playerRadius));
      const speed = GUN_SPEED + scene.playerSpeed;
      // Point at the nearest enemy that is almost dead ahead.
      const target = enemies.filter((e) => lockedOn(pos, playerForward, e.pos, scene.scoped))
        .sort((a, b) => dist(a.pos, pos) - dist(b.pos, pos))[0];
      const aim = target ? normalize(sub(target.pos, pos)) : playerForward;
      this.bullets.push({ pos, velocity: scale(aim, speed), mine: true, age: 0 });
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
      const to = sub(playerPos, e.pos);
      if (length(to) === 0) continue;
      this.bullets.push({ pos: e.pos, velocity: scale(normalize(to), ENEMY_BULLET_SPEED), mine: false, age: 0 });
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
        if (segmentDistance(playerPos, from, b.pos) < scene.playerRadius / 2 + 1) {
          this.hull = Math.max(0, this.hull - 1);
          events.hit = true;
          return false;
        }
      }
      return b.age < LIFE && b.pos[1] > 0 && !scene.solid(b.pos);
    });

    for (const blast of this.blasts) blast.age += dt;
    this.blasts = this.blasts.filter((b) => b.age < BLAST_TIME);
    return events;
  }
}
