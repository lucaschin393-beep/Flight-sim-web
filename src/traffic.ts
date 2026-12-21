/**
 * World 2's oncoming planes: big airliners, and enemy fighters (every second one). They fly from the runway end toward the start, through the same
 * gaps as you, each keeping to one side so there is room to pass. Where they are depends only on
 * the level clock, so every attempt at a level is the same.
 */
import type { Level } from './levels';
import { airlinerMesh, gunPod, jetMesh } from './meshes';
import type { Model } from './meshes';
import { eulerBasis } from './vec';
import type { Vec3 } from './vec';

export const TRAFFIC_SPEED = 40; // m/s
export const TRAFFIC_LANE = 16; // metres a plane keeps to one side of the middle of a gap
const AIRLINER_SCALE = 0.85;
const FIGHTER_SCALE = 1.2;
/** Half sizes [x, y, z] of the fuselage and the wings, for collisions. */
const AIRLINER_BOXES: readonly Vec3[] = [[2.0, 2.5, 13.6], [14.1, 1.8, 3.9]];
const FIGHTER_BOXES: readonly Vec3[] = [[1.2, 1.5, 6.8], [5.6, 1.0, 2.5]];
/** Half the wingspan of the widest traffic. */
export const TRAFFIC_HALF_SPAN = AIRLINER_BOXES[1][0];

export interface Traffic {
  id: number;
  lane: number; // + or - TRAFFIC_LANE
  enemy: boolean;
  pos: Vec3;
  /** Direction of flight (not unit length). */
  heading: Vec3;
}

const resize = (polys: Model['body'], s: number) =>
  polys.map((p) => ({ ...p, verts: p.verts.map((v) => v.map((c) => c * s) as unknown as Vec3) }));

/** The airliner model the traffic uses: a red tail, so it can't be mistaken for yours. */
export function trafficModel(): Model {
  const model = airlinerMesh([215, 40, 40]);
  return { body: resize(model.body, AIRLINER_SCALE), gear: resize(model.gear, AIRLINER_SCALE) };
}

/** The enemy fighter: the jet, repainted black and red. */
/** The muzzles of a fighter's two wing guns, before scaling. */
const FIGHTER_GUNS_UNSCALED: readonly Vec3[] = [[2.8, -0.42, 0.45], [-2.8, -0.42, 0.45]];

export function fighterModel(): Model {
  const model = jetMesh();
  const body = model.body.map((p) => ({
    ...p, color: (p.color[0] > 140 ? [200, 30, 30] : [52, 36, 40]) as unknown as Vec3,
  }));
  for (const [x, y, z] of FIGHTER_GUNS_UNSCALED) body.push(...gunPod(x, y, -3.0, -0.8, z, 0.2, [60, 30, 34], [24, 24, 28]));
  return { body: resize(body, FIGHTER_SCALE), gear: [] };
}

/** Which way a plane in the traffic faces: [forward, right, up], as it is drawn. */
export function trafficBasis(t: Traffic): [Vec3, Vec3, Vec3] {
  const [hx, hy, hz] = t.heading;
  return eulerBasis(Math.atan2(hx, hz), Math.atan2(hy, Math.hypot(hx, hz)), 0);
}

/** Where an enemy fighter's wing guns are now, in the world. */
export function gunPositions(t: Traffic): Vec3[] {
  const [fwd, right, up] = trafficBasis(t);
  return FIGHTER_GUNS_UNSCALED.map(([x, y, z]) => {
    const [a, b, c] = [x * FIGHTER_SCALE, y * FIGHTER_SCALE, z * FIGHTER_SCALE];
    return [0, 1, 2].map((i) => t.pos[i] + right[i] * a + up[i] * b + fwd[i] * c) as unknown as Vec3;
  });
}

/** The line down the middle of the level: [z, x, y] points in order of z. */
function route(level: Level): [number, number, number][] {
  const points: [number, number, number][] = [];
  level.rows.forEach((row, i) => {
    const next = level.rows.slice(i).find((r) => 'gap' in r);
    const x = 'gap' in row ? row.gap : next && 'gap' in next ? next.gap : 0;
    const y = 'gap' in row ? 80 : row.over + 30;
    // Level and straight while passing the towers.
    points.push([row.z - 35, x, y], [row.z + 35, x, y]);
  });
  points.push([level.runway.z, level.runway.x, 90]);
  return points;
}

/** Position and direction at distance `z` along the level. */
function at(points: [number, number, number][], z: number): { x: number; y: number; dx: number; dy: number } {
  const i = points.findIndex((p) => p[0] >= z);
  if (i <= 0) {
    const [, x, y] = i === 0 ? points[0] : points[points.length - 1];
    return { x, y, dx: 0, dy: 0 };
  }
  const [z0, x0, y0] = points[i - 1], [z1, x1, y1] = points[i];
  const t = (z - z0) / (z1 - z0);
  return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, dx: (x1 - x0) / (z1 - z0), dy: (y1 - y0) / (z1 - z0) };
}

/**
 * The traffic in the air `time` seconds into a level. `count` planes start spread between the
 * second half of the first stretch and the runway; each leaves once it is well behind the start.
 */
export function trafficAt(level: Level, count: number, time: number, world = 1): Traffic[] {
  const points = route(level);
  const from = level.rows[0].z + 400, to = level.runway.z;
  const out: Traffic[] = [];
  for (let id = 0; id < count; id++) {
    const z = from + ((to - from) * id) / count - TRAFFIC_SPEED * time;
    if (z < level.start[2] - 200) continue;
    const lane = id % 2 ? -TRAFFIC_LANE : TRAFFIC_LANE;
    // World 1 mixes airliners and fighters evenly; later worlds are mostly fighters.
    const p = at(points, z);
    out.push({ id, lane, enemy: world === 1 ? id % 2 === 1 : id % 3 !== 0, pos: [p.x + lane, p.y, z], heading: [-p.dx, -p.dy, -1] });
  }
  return out;
}

/** Half sizes of the boxes (round the plane's centre, lined up with the world axes) you can fly into. */
export const trafficBoxes = (plane: Traffic): readonly Vec3[] => (plane.enemy ? FIGHTER_BOXES : AIRLINER_BOXES);

/** Whether any of these world points is inside the traffic plane. */
export function hitsTraffic(plane: Traffic, points: readonly Vec3[]): boolean {
  const boxes = trafficBoxes(plane);
  return points.some((p) => boxes.some((half) => half.every((h, i) => Math.abs(p[i] - plane.pos[i]) <= h)));
}
