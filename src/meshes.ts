/** Low-poly shape builders. A polygon is { verts, color, normal }; normal is null for unlit polygons. */
import { cross, dot, normalize, sub } from './vec';
import type { RGB, Vec3 } from './vec';

export interface Poly {
  verts: Vec3[];
  color: RGB;
  normal: Vec3 | null;
}

type Pair = readonly [number, number];
type ColorFn = (k: number, i: number) => RGB;

/** Build a polygon whose normal points away from `center`. */
export function orientedPoly(verts: Vec3[], color: RGB, center: Vec3): Poly {
  let n = normalize(cross(sub(verts[1], verts[0]), sub(verts[2], verts[0])));
  const c = [0, 1, 2].map((i) => verts.reduce((s, v) => s + v[i], 0) / verts.length);
  if (dot(n, [c[0] - center[0], c[1] - center[1], c[2] - center[2]]) < 0) {
    n = [-n[0], -n[1], -n[2]];
  }
  return { verts, color, normal: n };
}

export function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: RGB): Poly[] {
  const h = [sx / 2, sy / 2, sz / 2];
  const center: Vec3 = [cx, cy, cz];
  const polys: Poly[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const [a, b] = [0, 1, 2].filter((i) => i !== axis);
      const quad: Vec3[] = [];
      for (const [da, db] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0];
        p[axis] = center[axis] + sign * h[axis];
        p[a] = center[a] + da * h[a];
        p[b] = center[b] + db * h[b];
        quad.push([p[0], p[1], p[2]]);
      }
      polys.push(orientedPoly(quad, color, center));
    }
  }
  return polys;
}

/** Upright pyramid/cone. `colors` is cycled per side. */
export function cone(cx: number, baseY: number, cz: number, radius: number, height: number, sides: number,
                     colors: readonly RGB[]): Poly[] {
  const apex: Vec3 = [cx, baseY + height, cz];
  const center: Vec3 = [cx, baseY + height * 0.3, cz];
  const ring: Vec3[] = [];
  for (let i = 0; i < sides; i++) {
    ring.push([cx + radius * Math.cos((2 * Math.PI * i) / sides), baseY, cz + radius * Math.sin((2 * Math.PI * i) / sides)]);
  }
  return ring.map((_, i) => orientedPoly([ring[i], ring[(i + 1) % sides], apex], colors[i % colors.length], center));
}

/** Convex hexahedron from 8 vertices: 0-3 one quad, 4-7 the quad opposite it. */
export function prism(v: Vec3[], color: RGB): Poly[] {
  const center: Vec3 = [0, 1, 2].map((i) => v.reduce((s, p) => s + p[i], 0) / 8) as unknown as Vec3;
  const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2], [0, 4, 5, 1], [3, 2, 6, 7]];
  return faces.map((f) => orientedPoly(f.map((i) => v[i]), color, center));
}

/** Smooth body along z. stations: [z, halfWidth, halfHeight, centreY], nose first. */
/**
 * An anti-aircraft gun, in two parts. `base`: a ring of sandbags round a concrete pad, with the
 * pivot at the origin (the ground is at y = -2.5). `turret`: the mount and two long barrels,
 * pointing along +z, to be turned toward the target.
 */
export function batteryPolys(): { base: Poly[]; turret: Poly[] } {
  const sand: RGB = [150, 132, 96], concrete: RGB = [112, 112, 108], olive: RGB = [84, 92, 60], dark: RGB = [34, 36, 34];
  const base = [
    ...box(0, -2.3, 0, 8, 0.3, 8, concrete),
  ];
  for (let i = 0; i < 10; i++) { // sandbag wall
    const a = (i / 10) * Math.PI * 2;
    base.push(...box(Math.cos(a) * 4.2, -1.8, Math.sin(a) * 4.2, 2.4, 1.2, 1.2, sand));
  }
  base.push(...box(0, -1.3, 0, 1.6, 2.4, 1.6, olive)); // pedestal
  const turret = [...box(0, 0, -0.3, 2.6, 1.4, 2.4, olive), ...box(0, 0.8, -0.6, 1.2, 0.5, 1.2, dark)];
  for (const x of [-0.55, 0.55]) {
    turret.push(...loft([[0.6, 0.18, 0.18, 0.15], [5.2, 0.14, 0.14, 0.15], [5.3, 0.22, 0.22, 0.15], [5.9, 0.22, 0.22, 0.15]], 6, () => dark, x));
  }
  return { base, turret };
}

/**
 * A missile `len` long, centred on the origin with its nose toward +z: a white body with a dark
 * seeker head, a red band and four tail fins.
 */
export function missilePolys(len: number): Poly[] {
  const r = len * 0.055, h = len / 2;
  const white: RGB = [232, 234, 236], dark: RGB = [40, 42, 48], red: RGB = [200, 40, 40];
  const polys = loft([[-h, r * 0.8, r * 0.8, 0], [-h + 0.06 * len, r, r, 0], [h - 0.22 * len, r, r, 0],
    [h - 0.18 * len, r, r, 0], [h - 0.08 * len, r * 0.75, r * 0.75, 0], [h, 0, 0, 0]], 8,
    (k) => (k === 2 ? red : k >= 4 ? dark : white));
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // tail fins
    polys.push(...box(dx * r * 1.9, dy * r * 1.9, -h + 0.1 * len, dx ? r * 2.2 : 0.02 * len, dy ? r * 2.2 : 0.02 * len, 0.16 * len, dark));
  }
  return polys;
}

/**
 * A gun pod slung under a wing at (x, y): a pointed pod from zBack to zFront with a pylon up to the
 * wing, and a barrel sticking out of its nose to `muzzle`, the z where the bullets come out.
 */
export function gunPod(x: number, y: number, zBack: number, zFront: number, muzzle: number, r: number, body: RGB, barrel: RGB,
                       pylonTop = y + 1.7 * r): Poly[] {
  const len = zFront - zBack, pylonBottom = y + 0.5 * r;
  return [
    ...loft([[zBack, 0.0, 0.0, y], [zBack + 0.15 * len, r * 0.8, r * 0.8, y], [zFront - 0.25 * len, r, r, y],
      [zFront, r * 0.55, r * 0.55, y]], 8, () => body, x),
    ...loft([[zFront - 0.05, r * 0.3, r * 0.3, y], [muzzle - 0.15, r * 0.3, r * 0.3, y], [muzzle - 0.1, r * 0.42, r * 0.42, y],
      [muzzle, r * 0.42, r * 0.42, y]], 6, () => barrel, x),
    ...box(x, (pylonBottom + pylonTop) / 2, zBack + 0.5 * len, r * 0.35, pylonTop - pylonBottom, len * 0.55, body), // pylon
  ];
}

export function loft(stations: readonly (readonly [number, number, number, number])[], sides: number,
                     colorFn: ColorFn, dx = 0): Poly[] {
  const rings: Vec3[][] = stations.map(([z, rx, ry, cy]) => {
    const ring: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      ring.push([dx + rx * Math.cos((2 * Math.PI * i) / sides), cy + ry * Math.sin((2 * Math.PI * i) / sides), z]);
    }
    return ring;
  });
  const polys: Poly[] = [];
  for (let k = 0; k < stations.length - 1; k++) {
    const axis: Vec3 = [dx, (stations[k][3] + stations[k + 1][3]) / 2, (stations[k][0] + stations[k + 1][0]) / 2];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      polys.push(orientedPoly([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]], colorFn(k, i), axis));
    }
  }
  const first = stations[1], last = stations[stations.length - 2];
  for (const [ring, nxt] of [[rings[0], first], [rings[rings.length - 1], last]] as const) {
    polys.push(orientedPoly(ring, colorFn(0, 0), [dx, nxt[3], nxt[0]]));
  }
  return polys;
}

/** Wheel: a short cylinder whose axis is x. */
export function cylinderX(cx: number, cy: number, cz: number, radius: number, width: number, sides: number,
                          color: RGB): Poly[] {
  const polys: Poly[] = [];
  const ends: Vec3[][] = [];
  for (const sx of [-1, 1]) {
    const ring: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      ring.push([cx + (sx * width) / 2, cy + radius * Math.cos((2 * Math.PI * i) / sides),
        cz + radius * Math.sin((2 * Math.PI * i) / sides)]);
    }
    ends.push(ring);
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    polys.push(orientedPoly([ends[0][i], ends[0][j], ends[1][j], ends[1][i]], color, [cx, cy, cz]));
  }
  for (const ring of ends) polys.push(orientedPoly(ring, [30, 32, 36], [cx, cy, cz]));
  return polys;
}

export interface WingSpec {
  x0: number;
  span: number;
  le: Pair;
  te: Pair;
  y: Pair;
  thick: Pair;
}

/** A tapered, swept wing section between span fractions t0..t1; le/te/y/thick are [root, tip]. */
export function wingPanel(t0: number, t1: number, side: number, color: RGB, w: WingSpec): Poly[] {
  const at = (t: number, pair: Pair) => pair[0] + (pair[1] - pair[0]) * t;
  const v: Vec3[] = [];
  for (const sign of [1, -1]) {
    for (const [t, lead] of [[t0, true], [t0, false], [t1, false], [t1, true]] as const) {
      const z = at(t, lead ? w.le : w.te);
      v.push([side * (w.x0 + w.span * t), at(t, w.y) + (sign * at(t, w.thick)) / 2, z]);
    }
  }
  return prism(v, color);
}

export interface FinSpec {
  x?: number;
  y?: Pair;
  le?: Pair;
  te?: Pair;
  w?: Pair;
}

/** Swept vertical fin at lateral offset x; y/le/te/w are [root, tip]. */
export function finPanel(color: RGB, spec: FinSpec = {}): Poly[] {
  const { x = 0, y = [0.3, 1.95], le = [-2.9, -3.75], te = [-4.25, -4.3], w = [0.07, 0.035] } = spec;
  const v: Vec3[] = [];
  for (const sign of [1, -1]) {
    v.push([x + sign * w[0], y[0], le[0]], [x + sign * w[0], y[0], te[0]],
      [x + sign * w[1], y[1], te[1]], [x + sign * w[1], y[1], le[1]]);
  }
  return prism(v, color);
}

/** Two-blade propeller turned by `angle` about the z axis, in front of the spinner. */
export function propeller(angle: number, z = 4.95, length = 1.35): Poly[] {
  const polys: Poly[] = [];
  for (let k = 0; k < 2; k++) {
    const a = angle + k * Math.PI;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pt = (r: number, w: number, zz: number): Vec3 => [ca * r - sa * w, sa * r + ca * w, zz];
    const v = [pt(0.15, -0.11, z), pt(length, -0.07, z), pt(length, 0.07, z), pt(0.15, 0.11, z),
      pt(0.15, -0.11, z - 0.07), pt(length, -0.07, z - 0.07), pt(length, 0.07, z - 0.07), pt(0.15, 0.11, z - 0.07)];
    polys.push(...prism(v, [40, 42, 48]));
  }
  return polys;
}

/** An aircraft model: body polygons and the landing gear polygons, in plane-local coordinates
 *  (x = right, y = up, z = forward). */
export interface Model {
  body: Poly[];
  gear: Poly[];
}

const WHEEL: RGB = [22, 24, 28];

export function trainerMesh(): Model {
  const white: RGB = [238, 238, 242], red: RGB = [196, 44, 44], grey: RGB = [200, 204, 212];
  const glass: RGB = [46, 78, 112], dark: RGB = [44, 46, 52];
  const bodyColor: ColorFn = (k, i) => {
    if (k <= 1) return red; // engine cowling
    if ([9, 0, 4, 5].includes(i)) return red; // cheat line
    return [6, 7, 8].includes(i) ? grey : white;
  };
  const body: Poly[] = [];
  body.push(...loft([[4.3, 0.25, 0.25, 0.0], [4.0, 0.55, 0.55, 0.0], [3.2, 0.66, 0.66, 0.0],
    [1.5, 0.7, 0.8, 0.05], [-0.5, 0.65, 0.8, 0.1], [-2.5, 0.45, 0.5, 0.2], [-4.2, 0.12, 0.2, 0.3]], 10, bodyColor));
  body.push(...loft([[2.0, 0.05, 0.05, 0.8], [1.5, 0.52, 0.38, 0.9], [0.2, 0.6, 0.42, 0.92],
    [-1.0, 0.45, 0.34, 0.86], [-1.7, 0.05, 0.05, 0.8]], 8, () => glass));
  body.push(...loft([[4.5, 0.02, 0.02, 0.0], [4.3, 0.2, 0.2, 0.0], [4.9, 0.05, 0.05, 0.0]], 8, () => dark)); // spinner

  const wing: WingSpec = { x0: 0.4, span: 5.1, le: [0.9, 0.6], te: [-1.1, -0.6], y: [-0.35, -0.15], thick: [0.22, 0.1] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 0.8, side, white, wing));
    body.push(...wingPanel(0.8, 1.0, side, red, wing)); // wing tip
  }
  const stab: WingSpec = { x0: 0.1, span: 2.0, le: [-3.2, -3.75], te: [-4.3, -4.15], y: [0.22, 0.28], thick: [0.1, 0.06] };
  for (const side of [1, -1]) body.push(...wingPanel(0.0, 1.0, side, white, stab));
  body.push(...finPanel(red));

  const gear: Poly[] = [];
  for (const x of [-1.3, 1.3]) { // main gear
    gear.push(...box(x * 0.85, -0.55, 0.5, 0.08, 0.5, 0.1, dark));
    gear.push(...cylinderX(x, -0.7, 0.5, 0.3, 0.2, 8, WHEEL));
  }
  gear.push(...box(0, -0.5, 3.0, 0.08, 0.4, 0.1, dark)); // nose gear
  gear.push(...cylinderX(0, -0.7, 3.0, 0.28, 0.16, 8, WHEEL));
  return { body, gear };
}

const wheel = (x: number, y: number, z: number, r = 0.3, w = 0.2): Poly[] => cylinderX(x, y, z, r, w, 8, WHEEL);

export function biplaneMesh(): Model {
  const yellow: RGB = [236, 200, 60], blue: RGB = [40, 76, 150], dark: RGB = [44, 46, 52], fabric: RGB = [226, 190, 70];
  const bodyColor: ColorFn = (k, i) => {
    if (k <= 1) return blue;
    return [1, 2, 3, 4, 9, 0].includes(i) ? fabric : [200, 168, 60];
  };
  const body: Poly[] = [];
  body.push(...loft([[3.2, 0.3, 0.3, 0.0], [2.9, 0.62, 0.62, 0.0], [2.2, 0.68, 0.68, 0.0],
    [0.8, 0.6, 0.7, 0.05], [-1.0, 0.5, 0.6, 0.12], [-3.0, 0.3, 0.35, 0.2], [-4.4, 0.1, 0.15, 0.25]], 10, bodyColor));
  body.push(...box(0, 0.78, 0.7, 0.7, 0.12, 0.5, dark)); // windscreen / cockpit rim
  const low: WingSpec = { x0: 0.4, span: 4.6, le: [0.6, 0.6], te: [-0.9, -0.9], y: [-0.35, -0.2], thick: [0.14, 0.12] };
  const up: WingSpec = { x0: 0.0, span: 5.0, le: [0.8, 0.8], te: [-0.8, -0.8], y: [1.15, 1.15], thick: [0.14, 0.12] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 1.0, side, yellow, low));
    body.push(...wingPanel(0.0, 1.0, side, yellow, up));
    for (const x of [1.6, 4.4]) { // interplane struts
      body.push(...box(side * x, 0.45, 0.45, 0.07, 1.4, 0.07, dark));
      body.push(...box(side * x, 0.45, -0.6, 0.07, 1.4, 0.07, dark));
    }
  }
  body.push(...box(0, 0.8, 0.3, 0.1, 0.5, 0.1, dark), ...box(0.6, 0.9, 0.3, 0.1, 0.4, 0.1, dark));
  body.push(...box(0.3, 0.9, 0.9, 0.1, 0.3, 0.1, dark));
  const stab: WingSpec = { x0: 0.1, span: 1.9, le: [-3.5, -3.9], te: [-4.6, -4.5], y: [0.22, 0.25], thick: [0.1, 0.06] };
  for (const side of [1, -1]) body.push(...wingPanel(0.0, 1.0, side, yellow, stab));
  body.push(...finPanel(blue, { y: [0.3, 1.7], le: [-3.2, -4.0], te: [-4.55, -4.6] }));
  const gear: Poly[] = [];
  for (const x of [-1.1, 1.1]) {
    gear.push(...box(x * 0.8, -0.3, 0.9, 0.07, 0.8, 0.07, dark));
    gear.push(...wheel(x, -0.7, 0.9, 0.32, 0.16));
  }
  gear.push(...box(0, -0.15, -3.5, 0.06, 0.1, 0.3, dark)); // tail skid
  return { body, gear };
}

export function jetMesh(): Model {
  const grey: RGB = [122, 130, 142], light: RGB = [168, 176, 188], dark: RGB = [44, 46, 52], glass: RGB = [60, 96, 130];
  const bodyColor: ColorFn = (k, i) => {
    if (k >= 5) return dark; // exhaust
    return [6, 7, 8].includes(i) ? light : grey;
  };
  const body: Poly[] = [];
  body.push(...loft([[6.2, 0.05, 0.05, 0.0], [5.0, 0.35, 0.35, 0.0], [3.0, 0.7, 0.62, 0.05],
    [0.0, 0.8, 0.7, 0.05], [-3.0, 0.78, 0.66, 0.05], [-4.6, 0.62, 0.5, 0.05], [-5.2, 0.5, 0.42, 0.05]], 10, bodyColor));
  body.push(...loft([[3.4, 0.05, 0.05, 0.55], [2.7, 0.4, 0.35, 0.7], [1.4, 0.48, 0.42, 0.78],
    [0.0, 0.4, 0.3, 0.7], [-0.8, 0.05, 0.05, 0.6]], 8, () => glass));
  const wing: WingSpec = { x0: 0.5, span: 4.2, le: [0.5, -2.6], te: [-3.1, -3.5], y: [-0.2, -0.1], thick: [0.18, 0.07] };
  const stab: WingSpec = { x0: 0.6, span: 2.2, le: [-3.2, -4.8], te: [-5.0, -5.4], y: [0.0, 0.0], thick: [0.14, 0.06] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 1.0, side, grey, wing));
    body.push(...wingPanel(0.0, 1.0, side, light, stab));
    body.push(...finPanel(grey, { x: side * 0.95, y: [0.5, 2.0], le: [-3.4, -4.7], te: [-5.0, -5.3], w: [0.06, 0.03] }));
  }
  for (const x of [-0.6, 0.6]) body.push(...box(x * 1.4, 0.0, 2.4, 0.5, 0.55, 1.6, dark)); // intakes
  const gear: Poly[] = [];
  gear.push(...box(0, -0.65, 3.4, 0.08, 0.4, 0.1, dark));
  gear.push(...wheel(0, -0.95, 3.4, 0.25, 0.14));
  for (const x of [-1.2, 1.2]) {
    gear.push(...box(x, -0.7, -0.5, 0.08, 0.5, 0.1, dark));
    gear.push(...wheel(x, -0.95, -0.5, 0.25, 0.16));
  }
  return { body, gear };
}

export function airlinerMesh(blue: RGB = [40, 80, 170]): Model {
  const white: RGB = [240, 240, 244], grey: RGB = [206, 210, 218];
  const dark: RGB = [44, 46, 52], glass: RGB = [40, 60, 90];
  const bodyColor: ColorFn = (k, i) => {
    if ([1, 2, 3].includes(i)) return white;
    if ([9, 0, 4, 5].includes(i)) return k !== 0 ? blue : white; // window / cheat line
    return grey;
  };
  const gear: Poly[] = [];
  const body: Poly[] = [];
  body.push(...loft([[15.5, 0.3, 0.3, 0.3], [14.0, 1.2, 1.2, 0.3], [11.0, 1.9, 1.95, 0.3],
    [5.0, 2.05, 2.1, 0.3], [-6.0, 2.05, 2.1, 0.3], [-11.0, 1.6, 1.7, 0.7],
    [-15.0, 0.9, 1.1, 1.3], [-16.0, 0.3, 0.4, 1.5]], 10, bodyColor));
  body.push(...loft([[15.0, 0.9, 0.5, 1.0], [14.2, 1.15, 0.7, 1.05], [13.4, 1.2, 0.5, 1.1]], 6, () => glass)); // windscreen
  const wing: WingSpec = { x0: 1.6, span: 15.0, le: [3.0, -4.5], te: [-3.5, -7.5], y: [-1.1, 0.4], thick: [0.9, 0.25] };
  const stab: WingSpec = { x0: 0.8, span: 5.2, le: [-11.5, -15.0], te: [-15.0, -16.5], y: [1.1, 1.8], thick: [0.4, 0.15] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 1.0, side, white, wing));
    body.push(...wingPanel(0.0, 1.0, side, white, stab));
    const ex = side * 6.2; // under-wing engine
    body.push(...loft([[4.2, 0.0, 0.0, -2.2], [4.0, 1.0, 1.0, -2.2], [1.5, 1.15, 1.15, -2.2],
      [-2.0, 1.0, 1.0, -2.2], [-2.8, 0.6, 0.6, -2.2]], 10, (k) => (k === 0 ? dark : grey), ex));
    body.push(...box(ex, -1.5, -0.8, 0.3, 0.8, 1.6, grey)); // pylon
    gear.push(...box(side * 4.5, -2.0, 0.5, 0.2, 1.4, 0.2, dark));
    gear.push(...cylinderX(side * 4.5, -2.9, 0.5, 0.5, 0.5, 8, WHEEL));
  }
  body.push(...finPanel(blue, { y: [1.6, 6.8], le: [-9.0, -14.5], te: [-15.0, -16.2], w: [0.25, 0.1] }));
  gear.push(...box(0, -2.0, 11.0, 0.2, 1.2, 0.2, dark));
  gear.push(...cylinderX(0, -2.8, 11.0, 0.45, 0.4, 8, WHEEL));
  return { body, gear };
}

/**
 * Afterburner plume behind a nozzle at (0, y, z): glows from mid throttle, roars at full.
 * Returns unlit polygons (normal null); `t` drives the flicker.
 */
export function exhaustFlame(throttle: number, t: number, z: number, y: number, radius: number): Poly[] {
  const power = (throttle - 0.3) / 0.7;
  if (power <= 0) return [];
  const flick = 1 + 0.12 * Math.sin(t * 9) + 0.08 * Math.sin(t * 23 + 1);
  const length = radius * (3 + 9 * power ** 1.5) * flick;
  const polys: Poly[] = [];
  const layers: [number, number, RGB, RGB][] = [
    [1.0, 1.0, [255, 120, 30], [255, 180, 60]],
    [0.6, 0.62, [255, 200, 90], [255, 244, 200]],
  ];
  for (const [scale, lengthK, outer, inner] of layers) {
    const r = radius * scale, ln = length * lengthK;
    const stations: [number, number, number, number][] = [
      [z + 0.05, r * 0.85, r * 0.85, y], [z - ln * 0.3, r, r, y],
      [z - ln * 0.65, r * 0.55, r * 0.55, y], [z - ln, 0.03, 0.03, y]];
    for (const p of loft(stations, 8, (k) => (k < 2 ? outer : inner))) {
      polys.push({ verts: p.verts, color: p.color, normal: null });
    }
  }
  return polys;
}

/** Move polygons by (dx, dy, dz). */
export function shift(polys: Poly[], dx: number, dy: number, dz: number): Poly[] {
  return polys.map((p) => ({ ...p, verts: p.verts.map(([x, y, z]) => [x + dx, y + dy, z + dz] as Vec3) }));
}

/** Motor-glider: a slim pod, very long thin wings and a T-tail. */
export function gliderMesh(): Model {
  const white: RGB = [244, 244, 246], orange: RGB = [236, 120, 40], grey: RGB = [196, 200, 206];
  const glass: RGB = [50, 84, 120], dark: RGB = [44, 46, 52];
  const body: Poly[] = [];
  body.push(...loft([[3.6, 0.15, 0.15, 0.0], [3.3, 0.42, 0.45, 0.0], [2.2, 0.5, 0.58, 0.0], [0.4, 0.44, 0.52, 0.05],
    [-1.6, 0.22, 0.26, 0.15], [-4.4, 0.08, 0.12, 0.25]], 10, (_k, i) => ([6, 7, 8].includes(i) ? grey : white)));
  body.push(...loft([[3.0, 0.05, 0.05, 0.35], [2.4, 0.38, 0.3, 0.42], [1.0, 0.42, 0.34, 0.46], [-0.2, 0.05, 0.05, 0.4]],
    8, () => glass)); // long canopy
  body.push(...loft([[3.8, 0.02, 0.02, 0.0], [3.6, 0.13, 0.13, 0.0], [4.05, 0.04, 0.04, 0.0]], 8, () => dark)); // spinner
  const wing: WingSpec = { x0: 0.3, span: 8.5, le: [0.6, 0.25], te: [-0.5, -0.15], y: [0.35, 0.95], thick: [0.14, 0.05] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 0.88, side, white, wing));
    body.push(...wingPanel(0.88, 1.0, side, orange, wing));
  }
  body.push(...finPanel(white, { y: [0.3, 1.9], le: [-3.3, -3.9], te: [-4.5, -4.4], w: [0.06, 0.04] }));
  const stab: WingSpec = { x0: 0.05, span: 1.6, le: [-3.85, -4.05], te: [-4.45, -4.4], y: [1.9, 1.9], thick: [0.07, 0.05] };
  for (const side of [1, -1]) body.push(...wingPanel(0.0, 1.0, side, orange, stab));
  const gear: Poly[] = [];
  gear.push(...box(0, -0.6, 0.3, 0.08, 0.3, 0.12, dark), ...wheel(0, -0.72, 0.3, 0.28, 0.16)); // single main wheel
  gear.push(...box(0, -0.45, 2.6, 0.06, 0.3, 0.08, dark), ...wheel(0, -0.78, 2.6, 0.2, 0.1)); // nose wheel
  for (const side of [1, -1]) gear.push(...box(side * 7.6, 0.6, 0.0, 0.08, 0.4, 0.08, dark)); // wingtip skids
  return { body, gear };
}

/** Twin-engine cargo plane: a fat body, high wing, two engines and an upswept tail. */
export function cargoMesh(): Model {
  const olive: RGB = [110, 122, 86], light: RGB = [150, 160, 120], dark: RGB = [44, 46, 52], glass: RGB = [40, 62, 90];
  const body: Poly[] = [];
  body.push(...loft([[6.0, 0.4, 0.4, 0.1], [5.4, 1.0, 1.0, 0.0], [4.2, 1.25, 1.25, 0.0], [-2.0, 1.25, 1.25, 0.0],
    [-4.5, 0.8, 0.85, 0.5], [-6.6, 0.25, 0.3, 1.0]], 10, (_k, i) => ([6, 7, 8].includes(i) ? light : olive)));
  body.push(...loft([[5.6, 0.05, 0.05, 0.75], [5.15, 0.85, 0.42, 0.9], [4.5, 0.95, 0.45, 1.0], [4.0, 0.05, 0.05, 1.1]],
    8, () => glass)); // cockpit windows
  const wing: WingSpec = { x0: 1.0, span: 8.0, le: [1.4, 1.0], te: [-1.1, -0.6], y: [1.25, 1.35], thick: [0.36, 0.16] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 1.0, side, olive, wing));
    body.push(...loft([[2.4, 0.2, 0.2, 0.85], [2.1, 0.5, 0.52, 0.85], [-0.4, 0.5, 0.52, 0.85], [-1.4, 0.2, 0.25, 0.95]],
      8, (k) => (k === 0 ? dark : olive), side * 3.2)); // engine nacelle
  }
  const stab: WingSpec = { x0: 0.2, span: 3.4, le: [-4.6, -5.6], te: [-6.4, -6.5], y: [1.1, 1.3], thick: [0.2, 0.08] };
  for (const side of [1, -1]) body.push(...wingPanel(0.0, 1.0, side, olive, stab));
  body.push(...finPanel(olive, { y: [1.0, 4.0], le: [-3.8, -5.6], te: [-6.5, -6.7], w: [0.14, 0.06] }));
  const gear: Poly[] = [];
  for (const side of [1, -1]) {
    gear.push(...box(side * 1.15, -1.3, -0.3, 0.15, 0.5, 0.2, dark));
    gear.push(...wheel(side * 1.3, -1.5, -0.3, 0.4, 0.3), ...wheel(side * 1.3, -1.5, 0.6, 0.4, 0.3));
  }
  gear.push(...box(0, -1.2, 4.3, 0.1, 0.6, 0.12, dark), ...wheel(0, -1.5, 4.3, 0.34, 0.2));
  return { body, gear };
}

/** Aerobatic stunt plane: short and stubby, big control surfaces, a sunburst paint job. */
export function stuntMesh(): Model {
  const red: RGB = [214, 36, 48], white: RGB = [245, 245, 245], blue: RGB = [30, 60, 150], glass: RGB = [50, 80, 120];
  const dark: RGB = [44, 46, 52];
  const body: Poly[] = [];
  body.push(...loft([[3.1, 0.25, 0.25, 0.0], [2.8, 0.55, 0.55, 0.0], [1.8, 0.62, 0.64, 0.0], [0.2, 0.55, 0.62, 0.05],
    [-1.6, 0.32, 0.38, 0.15], [-3.1, 0.1, 0.15, 0.25]], 10, (k, i) => (k <= 1 ? red : i % 2 ? white : red)));
  body.push(...loft([[1.2, 0.05, 0.05, 0.6], [0.8, 0.42, 0.34, 0.68], [-0.2, 0.44, 0.38, 0.7], [-0.9, 0.05, 0.05, 0.62]],
    8, () => glass)); // bubble canopy
  body.push(...loft([[3.3, 0.02, 0.02, 0.0], [3.1, 0.2, 0.2, 0.0], [3.6, 0.05, 0.05, 0.0]], 8, () => blue)); // spinner
  const wing: WingSpec = { x0: 0.4, span: 3.4, le: [0.9, 0.7], te: [-0.9, -0.6], y: [-0.1, -0.05], thick: [0.26, 0.14] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 0.33, side, white, wing));
    body.push(...wingPanel(0.33, 0.66, side, red, wing));
    body.push(...wingPanel(0.66, 1.0, side, white, wing));
  }
  const stab: WingSpec = { x0: 0.1, span: 1.6, le: [-2.3, -2.7], te: [-3.2, -3.1], y: [0.25, 0.25], thick: [0.1, 0.06] };
  for (const side of [1, -1]) body.push(...wingPanel(0.0, 1.0, side, red, stab));
  body.push(...finPanel(blue, { y: [0.3, 1.8], le: [-2.0, -2.8], te: [-3.2, -3.3], w: [0.07, 0.04] }));
  const gear: Poly[] = [];
  for (const side of [1, -1]) {
    gear.push(...box(side * 0.6, -0.5, 1.0, 0.08, 0.5, 0.1, dark));
    gear.push(...wheel(side * 0.75, -0.75, 1.0, 0.28, 0.16));
  }
  gear.push(...box(0, -0.15, -2.9, 0.06, 0.1, 0.3, dark)); // tail skid
  return { body, gear };
}

/** A small enemy drone: a stubby pod, a little swept wing, twin fins and a glowing red eye. */
export function droneMesh(): Poly[] {
  const shell: RGB = [58, 60, 66], dark: RGB = [26, 26, 30], red: RGB = [255, 40, 40];
  const body: Poly[] = [];
  body.push(...loft([[1.7, 0.05, 0.05, 0.0], [1.3, 0.35, 0.3, 0.0], [-0.6, 0.4, 0.32, 0.05], [-1.4, 0.18, 0.15, 0.1]], 8,
    (k) => (k === 0 ? red : shell)));
  const wing: WingSpec = { x0: 0.25, span: 2.3, le: [0.7, -0.9], te: [-1.1, -1.25], y: [0.0, 0.15], thick: [0.12, 0.05] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 1.0, side, shell, wing));
    body.push(...finPanel(dark, { x: side * 0.45, y: [0.2, 0.9], le: [-0.7, -1.1], te: [-1.3, -1.35], w: [0.05, 0.03] }));
  }
  body.push(...box(0, 0.12, 1.45, 0.3, 0.14, 0.2, red)); // the eye
  return body;
}

/** Delta-wing interceptor: a long needle nose, a big triangle wing and one fin. */
export function interceptorMesh(): Model {
  const steel: RGB = [92, 104, 124], light: RGB = [150, 160, 176], yellow: RGB = [240, 200, 40];
  const dark: RGB = [40, 42, 48], glass: RGB = [70, 110, 150];
  const body: Poly[] = [];
  body.push(...loft([[8.2, 0.03, 0.03, 0.0], [6.0, 0.35, 0.35, 0.0], [3.0, 0.7, 0.65, 0.05], [-2.0, 0.8, 0.7, 0.05],
    [-5.6, 0.62, 0.55, 0.05], [-6.2, 0.55, 0.5, 0.05]], 10, (k, i) => (k >= 4 ? dark : [6, 7, 8].includes(i) ? light : steel)));
  body.push(...loft([[4.4, 0.05, 0.05, 0.5], [3.7, 0.4, 0.35, 0.68], [2.4, 0.46, 0.4, 0.74], [1.2, 0.05, 0.05, 0.62]],
    8, () => glass));
  const wing: WingSpec = { x0: 0.6, span: 4.6, le: [2.4, -4.4], te: [-5.8, -5.6], y: [-0.1, -0.3], thick: [0.3, 0.06] };
  for (const side of [1, -1]) {
    body.push(...wingPanel(0.0, 0.85, side, steel, wing));
    body.push(...wingPanel(0.85, 1.0, side, yellow, wing));
    body.push(...box(side * 0.95, -0.25, 1.6, 0.55, 0.6, 2.2, dark)); // intakes
  }
  body.push(...finPanel(steel, { y: [0.6, 3.2], le: [-2.6, -5.0], te: [-5.9, -6.1], w: [0.12, 0.05] }));
  body.push(...finPanel(yellow, { y: [2.6, 3.2], le: [-4.6, -5.0], te: [-5.95, -6.1], w: [0.13, 0.06] })); // fin tip
  const gear: Poly[] = [];
  gear.push(...box(0, -0.75, 4.2, 0.08, 0.6, 0.1, dark), ...wheel(0, -1.05, 4.2, 0.26, 0.14));
  for (const side of [1, -1]) {
    gear.push(...box(side * 1.6, -0.75, -2.2, 0.08, 0.7, 0.12, dark));
    gear.push(...wheel(side * 1.6, -1.05, -2.2, 0.3, 0.2));
  }
  return { body, gear };
}
