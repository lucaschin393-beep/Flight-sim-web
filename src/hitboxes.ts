/**
 * The debug view of what can collide with what (K, or the Hitboxes button). This builds the lines
 * and points in game coordinates from the same numbers the collision checks use; sceneview.ts
 * draws them. No DOM or WebGL here.
 */
import { ENEMY_HIT_RADIUS, playerHitRadius } from './combat';
import { COIN_RADIUS } from './fleet';
import { STRIP_HALF_WIDTH, STRIP_LENGTH } from './levels';
import type { Level } from './levels';
import type { Plane } from './plane';
import { trafficBoxes } from './traffic';
import type { Traffic } from './traffic';
import type { RGB, Vec3 } from './vec';
import type { Shape, World } from './world';

export const HITBOX_COLORS = {
  body: [255, 60, 60] as RGB, // your plane: crash if it touches anything
  wing: [255, 170, 40] as RGB, // your wings: a building or tree snaps the wing off
  wheels: [80, 160, 255] as RGB, // your landing gear
  solid: [255, 240, 60] as RGB, // buildings, mountains, trees
  traffic: [255, 70, 230] as RGB, // other planes; and how close your bullets must pass an enemy
  shield: [120, 255, 255] as RGB, // enemy bullets that pass this close to you hit
  coin: [90, 255, 120] as RGB, // fly your plane's centre into this to take a coin
  runway: [255, 255, 255] as RGB, // where a City Run touchdown counts
};

const RANGE = 1500; // metres around the plane in which obstacles are drawn

export interface Line {
  a: Vec3;
  b: Vec3;
  color: RGB;
}

export interface Dot {
  p: Vec3;
  color: RGB;
}

export interface HitboxInput {
  plane: Plane;
  world: World;
  traffic: readonly Traffic[];
  /** Coins still in the air, in a City Run. */
  coins: readonly Vec3[];
  level: Level | null;
  guns: boolean;
}

/** The 12 edges of an axis-aligned box from `lo` to `hi`. */
function box(out: Line[], lo: Vec3, hi: Vec3, color: RGB): void {
  const c = (i: number): Vec3 => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]];
  for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
    out.push({ a: c(i), b: c(j), color });
  }
}

/** A ring of `n` segments round the vertical axis at (x, y, z). */
function ring(out: Line[], x: number, y: number, z: number, r: number, color: RGB, n = 16): void {
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n;
    out.push({ a: [x + r * Math.cos(a0), y, z + r * Math.sin(a0)], b: [x + r * Math.cos(a1), y, z + r * Math.sin(a1)], color });
  }
}

/** Three great circles: enough to read a sphere. */
function sphere(out: Line[], c: Vec3, r: number, color: RGB, n = 16): void {
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n;
    const [c0, s0, c1, s1] = [Math.cos(a0) * r, Math.sin(a0) * r, Math.cos(a1) * r, Math.sin(a1) * r];
    out.push({ a: [c[0] + c0, c[1] + s0, c[2]], b: [c[0] + c1, c[1] + s1, c[2]], color });
    out.push({ a: [c[0], c[1] + c0, c[2] + s0], b: [c[0], c[1] + c1, c[2] + s1], color });
    out.push({ a: [c[0] + c0, c[1], c[2] + s0], b: [c[0] + c1, c[1], c[2] + s1], color });
  }
}

function shape(out: Line[], s: Shape): void {
  const color = HITBOX_COLORS.solid;
  if (s.kind === 'box') {
    box(out, [s.x - s.sx / 2, 0, s.z - s.sz / 2], [s.x + s.sx / 2, s.h, s.z + s.sz / 2], color);
    return;
  }
  ring(out, s.x, 0.3, s.z, s.radius, color, 12);
  for (let k = 0; k < 8; k++) { // lines up the sides to the tip
    const a = (2 * Math.PI * k) / 8;
    out.push({ a: [s.x + s.radius * Math.cos(a), 0, s.z + s.radius * Math.sin(a)], b: [s.x, s.height, s.z], color });
  }
}

export function collectHitboxes(input: HitboxInput): { lines: Line[]; dots: Dot[] } {
  const { plane, world, traffic, coins, level, guns } = input;
  const lines: Line[] = [], dots: Dot[] = [];
  const spec = plane.spec;
  for (const [i, p] of plane.collisionPoints()) {
    const color = i >= spec.hitPoints.length ? HITBOX_COLORS.wheels
      : spec.isWingPoint(spec.hitPoints[i]) ? HITBOX_COLORS.wing : HITBOX_COLORS.body;
    dots.push({ p, color });
  }
  for (const obj of world.nearbyObjects(plane.pos)) {
    const s = obj.shape;
    if (!s || Math.hypot(s.x - plane.pos[0], s.z - plane.pos[2]) > RANGE) continue;
    shape(lines, s);
  }
  for (const t of traffic) {
    for (const half of trafficBoxes(t)) {
      box(lines, [t.pos[0] - half[0], t.pos[1] - half[1], t.pos[2] - half[2]],
        [t.pos[0] + half[0], t.pos[1] + half[1], t.pos[2] + half[2]], HITBOX_COLORS.traffic);
    }
    if (guns && t.enemy) sphere(lines, t.pos, ENEMY_HIT_RADIUS, HITBOX_COLORS.traffic);
  }
  if (guns) sphere(lines, plane.pos, playerHitRadius(spec.boundingRadius), HITBOX_COLORS.shield);
  for (const c of coins) sphere(lines, c, COIN_RADIUS + spec.boundingRadius / 2, HITBOX_COLORS.coin, 12);
  if (level) {
    const { x, z } = level.runway;
    box(lines, [x - STRIP_HALF_WIDTH, 0, z], [x + STRIP_HALF_WIDTH, 2, z + STRIP_LENGTH], HITBOX_COLORS.runway);
  }
  return { lines, dots };
}
