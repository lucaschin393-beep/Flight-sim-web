/**
 * The oncoming planes of Worlds 2 and 3: big airliners and enemy fighters, and in World 3 also
 * gunships, interceptors that fire homing missiles, and swarms of drones. They fly from the runway end toward the start, through the same
 * gaps as you, each keeping to one side so there is room to pass. Where they are depends only on
 * the level clock, so every attempt at a level is the same.
 */
import type { Level } from './levels';
import { airlinerMesh, box, cargoMesh, droneMesh, gunPod, interceptorMesh, jetMesh, missilePolys } from './meshes';
import type { Model } from './meshes';
import { eulerBasis } from './vec';
import type { RGB, Vec3 } from './vec';

export const TRAFFIC_SPEED = 40; // m/s
export const TRAFFIC_LANE = 16; // metres a plane keeps to one side of the middle of a gap
const AIRLINER_SCALE = 0.85;
const FIGHTER_SCALE = 1.2;
const GUNSHIP_SCALE = 1.5;
const INTERCEPTOR_SCALE = 1.2;
const DRONE_SCALE = 1.3;
/** Half sizes [x, y, z] of the fuselage and the wings, for collisions. */
const AIRLINER_BOXES: readonly Vec3[] = [[2.0, 2.5, 13.6], [14.1, 1.8, 3.9]];
const FIGHTER_BOXES: readonly Vec3[] = [[1.2, 1.5, 6.8], [5.6, 1.0, 2.5]];
const GUNSHIP_BOXES: readonly Vec3[] = [[2.2, 4.2, 10.0], [13.5, 2.8, 2.6]];
const INTERCEPTOR_BOXES: readonly Vec3[] = [[1.2, 2.0, 9.0], [6.2, 0.8, 3.6]];
const DRONE_BOXES: readonly Vec3[] = [[3.2, 1.0, 2.2]];

/** What a plane in the traffic is. Only airliners are harmless. */
export type TrafficKind = 'airliner' | 'fighter' | 'gunship' | 'interceptor' | 'drone';

/** World 3's mix, slot by slot (it repeats); a 'drone' slot is a swarm of three. */
const WORLD_3_MIX: readonly TrafficKind[] = ['airliner', 'fighter', 'drone', 'interceptor', 'gunship', 'fighter'];
/** Where the drones of a swarm fly, round the middle of their slot: a V, nose first. */
const SWARM: readonly Vec3[] = [[0, 2, 4], [-6, 0, -4], [6, 0, -4]];
/** Ids of the drones: kept clear of the slots' own ids. */
export const DRONE_ID = 100;
/** Half the wingspan of the widest traffic. */
export const TRAFFIC_HALF_SPAN = AIRLINER_BOXES[1][0];

export interface Traffic {
  id: number;
  /** Which of the level's traffic slots it flies in (a drone swarm shares one). */
  slot: number;
  kind: TrafficKind;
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

/** The muzzles of each kind's guns, before scaling. */
const FIGHTER_GUNS_UNSCALED: readonly Vec3[] = [[2.8, -0.42, 0.45], [-2.8, -0.42, 0.45]];
const GUNSHIP_GUNS_UNSCALED: readonly Vec3[] = [[5.6, 0.7, 3.2], [-5.6, 0.7, 3.2], [0, -1.4, 6.6]];
const INTERCEPTOR_RAILS_UNSCALED: readonly Vec3[] = [[3.0, -0.75, 0.4], [-3.0, -0.75, 0.4]];
const DRONE_GUNS_UNSCALED: readonly Vec3[] = [[0, -0.2, 1.8]];

/** The enemy fighter: the jet, repainted black and red. */

export function fighterModel(): Model {
  const model = jetMesh();
  const body = model.body.map((p) => ({
    ...p, color: (p.color[0] > 140 ? [200, 30, 30] : [52, 36, 40]) as unknown as Vec3,
  }));
  for (const [x, y, z] of FIGHTER_GUNS_UNSCALED) body.push(...gunPod(x, y, -3.0, -0.8, z, 0.2, [60, 30, 34], [24, 24, 28]));
  return { body: resize(body, FIGHTER_SCALE), gear: [] };
}

/** The gunship: the cargo twin, much bigger, in dark armour, with guns under its wings and in its chin. */
export function gunshipModel(): Model {
  const armour: RGB = [60, 62, 66], stripe: RGB = [170, 40, 30], dark: RGB = [28, 28, 32];
  // Glass stays glass (bluest); the light olive panels become a red stripe; everything else armour.
  const body = cargoMesh().body.map((p) => ({ ...p,
    color: (p.color[2] > p.color[0] + 20 ? p.color : p.color[0] > 140 ? stripe : p.color[0] < 50 ? dark : armour) as RGB }));
  for (const [x, y, z] of GUNSHIP_GUNS_UNSCALED) {
    if (x) body.push(...gunPod(x, y, 0.2, 2.2, z, 0.3, armour, dark, 1.15));
    else body.push(...box(0, -1.15, 5.2, 0.9, 0.6, 1.2, dark), ...gunPod(0, y, 4.4, 5.8, z, 0.28, dark, dark, -0.9)); // chin turret
  }
  for (const side of [1, -1]) { // propellers, as a blur
    body.push(...box(side * 3.2, 0.85, 2.5, 3.0, 0.18, 0.05, dark), ...box(side * 3.2, 0.85, 2.5, 0.18, 3.0, 0.05, dark));
  }
  return { body: resize(body, GUNSHIP_SCALE), gear: [] };
}

/** The interceptor: the delta jet in black and violet, with a homing missile under each wing. */
export function interceptorModel(): Model {
  const black: RGB = [34, 32, 40], violet: RGB = [130, 50, 190];
  const body = interceptorMesh().body.map((p) => ({ ...p, color: (p.color[2] > 140 && p.color[0] < 100 ? p.color : p.color[0] > 200 ? violet : black) as RGB }));
  for (const [x, y, z] of INTERCEPTOR_RAILS_UNSCALED) {
    body.push(...missilePolys(2.6).map((p) => ({ ...p, verts: p.verts.map(([a, b, c]) => [a + x, b + y, c + z - 0.9] as Vec3) })));
    body.push(...box(x, y + 0.35, z - 0.9, 0.1, 0.4, 1.2, black));
  }
  return { body: resize(body, INTERCEPTOR_SCALE), gear: [] };
}

/** One drone of a swarm. */
export function droneModel(): Model {
  return { body: resize(droneMesh(), DRONE_SCALE), gear: [] };
}

/** The model for each kind. */
export function modelFor(kind: TrafficKind): Model {
  return { airliner: trafficModel, fighter: fighterModel, gunship: gunshipModel, interceptor: interceptorModel, drone: droneModel }[kind]();
}

/** Which way a plane in the traffic faces: [forward, right, up], as it is drawn. */
export function trafficBasis(t: Traffic): [Vec3, Vec3, Vec3] {
  const [hx, hy, hz] = t.heading;
  return eulerBasis(Math.atan2(hx, hz), Math.atan2(hy, Math.hypot(hx, hz)), 0);
}

/** Where an enemy's guns (or an interceptor's missile rails) are now, in the world. */
export function gunPositions(t: Traffic): Vec3[] {
  const [fwd, right, up] = trafficBasis(t);
  const [guns, s] = ({
    airliner: [[], 1], fighter: [FIGHTER_GUNS_UNSCALED, FIGHTER_SCALE], gunship: [GUNSHIP_GUNS_UNSCALED, GUNSHIP_SCALE],
    interceptor: [INTERCEPTOR_RAILS_UNSCALED, INTERCEPTOR_SCALE], drone: [DRONE_GUNS_UNSCALED, DRONE_SCALE],
  } as const)[t.kind];
  return guns.map(([x, y, z]) => {
    const [a, b, c] = [x * s, y * s, z * s];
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
    // World 2 mixes airliners and fighters evenly; World 3 is mostly enemies, of every kind.
    const kind: TrafficKind = world === 1 ? (id % 2 ? 'fighter' : 'airliner') : world >= 2 ? WORLD_3_MIX[id % WORLD_3_MIX.length]
      : id % 3 ? 'fighter' : 'airliner';
    const p = at(points, z), heading: Vec3 = [-p.dx, -p.dy, -1], pos: Vec3 = [p.x + lane, p.y, z];
    if (kind === 'drone') {
      // The swarm weaves from side to side as it comes.
      const weave = 4 * Math.sin(time * 2.2 + id);
      SWARM.forEach(([dx, dy, dz], k) => out.push({ id: DRONE_ID + 3 * id + k, slot: id, kind, lane, enemy: true,
        pos: [pos[0] + dx + weave * (k === 0 ? 1 : -1), pos[1] + dy + 1.5 * Math.sin(time * 3.1 + k), pos[2] + dz], heading }));
    } else {
      out.push({ id, slot: id, kind, lane, enemy: kind !== 'airliner', pos, heading });
    }
  }
  return out;
}

/** Half sizes of the boxes (round the plane's centre, lined up with the world axes) you can fly into. */
export const trafficBoxes = (plane: Traffic): readonly Vec3[] => ({
  airliner: AIRLINER_BOXES, fighter: FIGHTER_BOXES, gunship: GUNSHIP_BOXES, interceptor: INTERCEPTOR_BOXES, drone: DRONE_BOXES,
})[plane.kind];

/** Whether any of these world points is inside the traffic plane. */
export function hitsTraffic(plane: Traffic, points: readonly Vec3[]): boolean {
  const boxes = trafficBoxes(plane);
  return points.some((p) => boxes.some((half) => half.every((h, i) => Math.abs(p[i] - plane.pos[i]) <= h)));
}
