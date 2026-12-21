/**
 * City Run: walled-in city levels. Dodge the towers and land on the runway at the destination.
 *
 * A level is a corridor running north (+z) from the start, with side walls and a ceiling you may
 * not cross. Rows of buildings block it: a `gap` row has one opening to fly through, and an `over`
 * row is a low block right across the corridor that you have to climb over.
 */
import { GameMap } from './maps';
import type { Poly } from './meshes';
import { Rng, hashSeed } from './rng';
import type { RGB, Vec3 } from './vec';
import { BUILDING_COLORS, CHUNK, World, makeBuilding } from './world';
import type { Obj } from './world';

export type Row =
  | { z: number; gap: number; width: number } // opening centred on x = gap
  | { z: number; over: number }; // height of the block to clear

export interface Level {
  name: string;
  destination: string;
  halfWidth: number;
  ceiling: number;
  start: Vec3;
  rows: readonly Row[];
  /** The destination runway: centre line x, and z of the end you approach. */
  runway: { x: number; z: number };
}

export const STRIP_LENGTH = 700;
export const STRIP_HALF_WIDTH = 35;

/** Whether a touchdown at (x, z) is on the level's runway. */
export function onStrip(level: Level, x: number, z: number): boolean {
  const r = level.runway;
  return Math.abs(x - r.x) <= STRIP_HALF_WIDTH && z >= r.z && z <= r.z + STRIP_LENGTH;
}

const START: Vec3 = [0, 80, 0];

/** The levels as first laid out; LEVELS is these squeezed tighter (see tighten). */
const LAYOUT: readonly Level[] = [
  {
    name: 'First Flight', destination: 'Old Town Square', halfWidth: 200, ceiling: 220, start: START,
    // starts late, to leave time for the tutorial
    rows: [{ z: 900, gap: 0, width: 180 }, { z: 1350, gap: 60, width: 170 },
      { z: 1800, gap: -40, width: 170 }, { z: 2250, gap: 30, width: 160 }],
    runway: { x: 0, z: 3100 },
  },
  {
    name: 'Zig Zag', destination: 'Harbour Exchange', halfWidth: 220, ceiling: 220, start: START,
    rows: [{ z: 500, gap: -60, width: 150 }, { z: 920, gap: 70, width: 140 }, { z: 1340, gap: -80, width: 140 },
      { z: 1760, gap: 60, width: 130 }, { z: 2180, gap: -50, width: 130 }],
    runway: { x: 40, z: 3000 },
  },
  {
    name: 'Up and Over', destination: 'Sky Garden', halfWidth: 200, ceiling: 240, start: START,
    rows: [{ z: 500, gap: 50, width: 140 }, { z: 950, over: 110 }, { z: 1450, gap: -60, width: 130 },
      { z: 1900, over: 140 }, { z: 2400, gap: 40, width: 130 }],
    runway: { x: -30, z: 3300 },
  },
  {
    name: 'Financial District', destination: 'Central Bank Plaza', halfWidth: 240, ceiling: 220, start: START,
    rows: [{ z: 500, gap: 90, width: 120 }, { z: 930, gap: -70, width: 115 }, { z: 1360, gap: 60, width: 115 },
      { z: 1790, gap: -100, width: 110 }, { z: 2220, gap: 30, width: 110 }, { z: 2650, gap: -60, width: 110 }],
    runway: { x: 50, z: 3500 },
  },
  {
    name: 'The Gauntlet', destination: 'Airport Gate', halfWidth: 220, ceiling: 230, start: START,
    rows: [{ z: 500, gap: -70, width: 110 }, { z: 920, gap: 50, width: 105 }, { z: 1360, over: 120 },
      { z: 1850, gap: -40, width: 100 }, { z: 2260, gap: 80, width: 100 }, { z: 2670, gap: -50, width: 95 },
      { z: 3120, over: 130 }, { z: 3600, gap: 20, width: 95 }],
    runway: { x: -40, z: 4450 },
  },
  {
    name: 'Stepping Stones', destination: 'Riverside Heliport', halfWidth: 210, ceiling: 240, start: START,
    rows: [{ z: 500, over: 100 }, { z: 1000, gap: -60, width: 110 }, { z: 1500, over: 130 },
      { z: 2050, gap: 70, width: 105 }, { z: 2550, over: 145 }, { z: 3100, gap: -20, width: 100 }],
    runway: { x: 0, z: 4000 },
  },
  {
    name: 'Slalom', destination: 'Stadium Field', halfWidth: 240, ceiling: 220, start: START,
    rows: [{ z: 500, gap: -90, width: 105 }, { z: 950, gap: 80, width: 100 }, { z: 1400, gap: -90, width: 100 },
      { z: 1850, gap: 80, width: 95 }, { z: 2300, gap: -90, width: 95 }, { z: 2750, gap: 80, width: 95 },
      { z: 3200, gap: -40, width: 95 }],
    runway: { x: 30, z: 4050 },
  },
  {
    name: 'Narrow Streets', destination: 'Market Quarter', halfWidth: 150, ceiling: 210, start: START,
    rows: [{ z: 500, gap: 40, width: 90 }, { z: 900, gap: -30, width: 88 }, { z: 1300, gap: 50, width: 85 },
      { z: 1700, gap: -40, width: 85 }, { z: 2100, gap: 30, width: 82 }, { z: 2500, gap: -50, width: 82 },
      { z: 2900, gap: 20, width: 80 }, { z: 3300, gap: -20, width: 80 }],
    runway: { x: 0, z: 4100 },
  },
  {
    name: 'Skyline', destination: 'Observatory Hill', halfWidth: 230, ceiling: 260, start: START,
    rows: [{ z: 500, gap: 60, width: 100 }, { z: 1000, over: 150 }, { z: 1550, gap: -80, width: 95 },
      { z: 2000, gap: 40, width: 90 }, { z: 2550, over: 165 }, { z: 3150, gap: -50, width: 90 },
      { z: 3600, gap: 70, width: 88 }, { z: 4150, over: 120 }],
    runway: { x: -20, z: 5100 },
  },
  {
    name: 'Grand Tour', destination: 'International Terminal', halfWidth: 250, ceiling: 240, start: START,
    rows: [{ z: 500, gap: -80, width: 95 }, { z: 930, gap: 60, width: 90 }, { z: 1400, over: 140 },
      { z: 1900, gap: -60, width: 85 }, { z: 2320, gap: 70, width: 85 }, { z: 2750, gap: -90, width: 85 },
      { z: 3250, over: 155 }, { z: 3800, gap: 50, width: 80 }, { z: 4220, gap: -60, width: 80 },
      { z: 4650, gap: 20, width: 80 }],
    runway: { x: 40, z: 5500 },
  },
  // -- World 2: the city at night --
  {
    name: 'Lights Out', destination: 'Lantern Wharf', halfWidth: 200, ceiling: 230, start: START,
    rows: [{ z: 500, gap: 60, width: 95 }, { z: 940, gap: -60, width: 95 }, { z: 1380, gap: 70, width: 92 },
      { z: 1820, gap: -50, width: 92 }, { z: 2260, gap: 30, width: 90 }],
    runway: { x: 0, z: 3110 },
  },
  {
    name: 'Neon Alley', destination: 'Arcade District', halfWidth: 150, ceiling: 210, start: START,
    rows: [{ z: 500, gap: -45, width: 85 }, { z: 940, gap: 40, width: 85 }, { z: 1380, gap: -50, width: 84 },
      { z: 1820, gap: 45, width: 82 }, { z: 2260, gap: -35, width: 82 }, { z: 2700, gap: 40, width: 80 }],
    runway: { x: 20, z: 3550 },
  },
  {
    name: 'Rooftop Run', destination: 'Moonlit Terrace', halfWidth: 210, ceiling: 250, start: START,
    rows: [{ z: 500, over: 110 }, { z: 1000, gap: 60, width: 90 }, { z: 1520, over: 140 },
      { z: 2020, gap: -70, width: 90 }, { z: 2540, over: 155 }, { z: 3040, gap: 40, width: 88 },
      { z: 3560, over: 120 }],
    runway: { x: -30, z: 4410 },
  },
  {
    name: 'Switchback', destination: 'Night Market', halfWidth: 240, ceiling: 220, start: START,
    rows: [{ z: 500, gap: -100, width: 92 }, { z: 940, gap: 80, width: 90 }, { z: 1380, gap: -100, width: 90 },
      { z: 1820, gap: 80, width: 88 }, { z: 2260, gap: -100, width: 88 }, { z: 2700, gap: 80, width: 86 },
      { z: 3140, gap: -60, width: 85 }],
    runway: { x: 40, z: 3990 },
  },
  {
    name: 'Glass Canyon', destination: 'Crystal Tower Pad', halfWidth: 130, ceiling: 220, start: START,
    rows: [{ z: 500, gap: 30, width: 82 }, { z: 940, gap: -30, width: 82 }, { z: 1380, gap: 35, width: 80 },
      { z: 1820, gap: -35, width: 80 }, { z: 2260, gap: 30, width: 80 }, { z: 2700, gap: -30, width: 80 },
      { z: 3140, gap: 35, width: 80 }, { z: 3580, gap: 0, width: 80 }],
    runway: { x: 0, z: 4430 },
  },
  {
    name: 'High Wire', destination: 'Antenna Peak', halfWidth: 220, ceiling: 270, start: START,
    rows: [{ z: 500, over: 150 }, { z: 1080, over: 160 }, { z: 1580, gap: -60, width: 88 },
      { z: 2100, over: 170 }, { z: 2600, gap: 70, width: 86 }, { z: 3120, over: 175 },
      { z: 3620, gap: -40, width: 85 }],
    runway: { x: 30, z: 4470 },
  },
  {
    name: 'Pinball', destination: 'Casino Strip', halfWidth: 250, ceiling: 230, start: START,
    rows: [{ z: 500, gap: 90, width: 88 }, { z: 940, gap: -50, width: 86 }, { z: 1380, gap: 100, width: 85 },
      { z: 1820, gap: -70, width: 85 }, { z: 2260, gap: 60, width: 84 }, { z: 2700, gap: -100, width: 84 },
      { z: 3140, gap: 40, width: 82 }, { z: 3580, gap: -60, width: 82 }, { z: 4020, gap: 20, width: 82 }],
    runway: { x: -40, z: 4870 },
  },
  {
    name: 'Blackout', destination: 'Power Station', halfWidth: 230, ceiling: 250, start: START,
    rows: [{ z: 500, gap: -80, width: 85 }, { z: 1020, over: 130 }, { z: 1520, gap: 70, width: 84 },
      { z: 1960, gap: -70, width: 82 }, { z: 2480, over: 150 }, { z: 2980, gap: 80, width: 82 },
      { z: 3420, gap: -60, width: 80 }, { z: 3940, over: 165 }, { z: 4440, gap: 30, width: 80 }],
    runway: { x: 20, z: 5290 },
  },
  {
    name: 'Red Eye', destination: 'Midnight Terminal', halfWidth: 260, ceiling: 240, start: START,
    rows: [{ z: 500, gap: 100, width: 84 }, { z: 940, gap: -60, width: 82 }, { z: 1380, gap: 90, width: 82 },
      { z: 1900, over: 140 }, { z: 2400, gap: -100, width: 80 }, { z: 2840, gap: 60, width: 80 },
      { z: 3280, gap: -90, width: 80 }, { z: 3800, over: 155 }, { z: 4300, gap: 70, width: 80 },
      { z: 4740, gap: -40, width: 80 }],
    runway: { x: -30, z: 5590 },
  },
  {
    name: 'The Final Approach', destination: 'Starlight Airport', halfWidth: 250, ceiling: 260, start: START,
    rows: [{ z: 500, gap: -90, width: 82 }, { z: 940, gap: 70, width: 80 }, { z: 1460, over: 150 },
      { z: 1960, gap: -80, width: 80 }, { z: 2400, gap: 80, width: 80 }, { z: 2920, over: 170 },
      { z: 3420, gap: -90, width: 80 }, { z: 3860, gap: 60, width: 80 }, { z: 4380, over: 120 },
      { z: 4880, gap: -70, width: 80 }, { z: 5320, gap: 50, width: 80 }, { z: 5760, gap: -20, width: 80 }],
    runway: { x: 0, z: 6610 },
  },
  // -- World 3: dusk, with more planes and harder turns --
  {
    name: 'Dusk Patrol', destination: 'Harbour Lights', halfWidth: 260, ceiling: 230, start: START,
    rows: [{ z: 500, gap: -100, width: 95 }, { z: 920, gap: 100, width: 92 }, { z: 1340, gap: -100, width: 90 },
      { z: 1760, gap: 100, width: 90 }, { z: 2180, gap: -100, width: 88 }],
    runway: { x: 0, z: 3180 },
  },
  {
    name: 'Hairpins', destination: 'Cable Car Station', halfWidth: 300, ceiling: 230, start: START,
    rows: [{ z: 500, gap: 100, width: 90 }, { z: 920, gap: -100, width: 88 }, { z: 1340, gap: 100, width: 88 },
      { z: 1760, gap: -100, width: 86 }, { z: 2180, gap: 100, width: 86 }, { z: 2600, gap: -100, width: 86 }],
    runway: { x: 30, z: 3600 },
  },
  {
    name: 'Crimson Climb', destination: 'Summit Helipad', halfWidth: 270, ceiling: 260, start: START,
    rows: [{ z: 500, over: 120 }, { z: 960, gap: -100, width: 90 }, { z: 1440, over: 130 },
      { z: 1900, gap: 100, width: 88 }, { z: 2380, over: 130 }, { z: 2840, gap: -100, width: 86 }],
    runway: { x: -20, z: 3840 },
  },
  {
    name: 'Scope Alley', destination: 'Sniper Row', halfWidth: 220, ceiling: 230, start: START,
    rows: [{ z: 500, gap: -100, width: 88 }, { z: 920, gap: 100, width: 86 }, { z: 1340, gap: -100, width: 86 },
      { z: 1760, gap: 100, width: 85 }, { z: 2180, gap: -90, width: 85 }, { z: 2600, gap: 90, width: 85 },
      { z: 3020, gap: -80, width: 85 }],
    runway: { x: 0, z: 4020 },
  },
  {
    name: 'Flak Street', destination: 'Battery Point', halfWidth: 300, ceiling: 240, start: START,
    rows: [{ z: 500, gap: 100, width: 90 }, { z: 920, gap: -100, width: 88 }, { z: 1400, over: 130 },
      { z: 1860, gap: 100, width: 86 }, { z: 2280, gap: -100, width: 86 }, { z: 2760, over: 130 },
      { z: 3220, gap: 100, width: 85 }, { z: 3640, gap: -100, width: 85 }],
    runway: { x: 40, z: 4640 },
  },
  {
    name: 'Zigzag Gauntlet', destination: 'Ironworks Yard', halfWidth: 320, ceiling: 230, start: START,
    rows: [{ z: 500, gap: -100, width: 90 }, { z: 920, gap: 100, width: 88 }, { z: 1340, gap: -100, width: 86 },
      { z: 1760, gap: 100, width: 86 }, { z: 2180, gap: -100, width: 85 }, { z: 2600, gap: 100, width: 85 },
      { z: 3020, gap: -100, width: 85 }, { z: 3440, gap: 100, width: 85 }],
    runway: { x: -30, z: 4440 },
  },
  {
    name: 'Cliffhanger', destination: 'Ridge Runway', halfWidth: 280, ceiling: 280, start: START,
    rows: [{ z: 500, over: 130 }, { z: 960, gap: 100, width: 88 }, { z: 1440, over: 130 },
      { z: 1900, gap: -100, width: 86 }, { z: 2380, over: 130 }, { z: 2840, gap: 100, width: 85 },
      { z: 3260, gap: -100, width: 85 }, { z: 3740, over: 130 }],
    runway: { x: 20, z: 4740 },
  },
  {
    name: 'Red Sky Rally', destination: 'Foundry Gate', halfWidth: 320, ceiling: 240, start: START,
    rows: [{ z: 500, gap: 90, width: 88 }, { z: 920, gap: -90, width: 86 }, { z: 1340, gap: 90, width: 86 },
      { z: 1820, over: 130 }, { z: 2280, gap: -90, width: 85 }, { z: 2700, gap: 90, width: 85 },
      { z: 3120, gap: -90, width: 84 }, { z: 3600, over: 130 }, { z: 4060, gap: 90, width: 84 }],
    runway: { x: 0, z: 5060 },
  },
  {
    name: 'Last Light', destination: 'Sundown Strip', halfWidth: 320, ceiling: 270, start: START,
    rows: [{ z: 500, gap: -100, width: 86 }, { z: 920, gap: 100, width: 85 }, { z: 1340, gap: -100, width: 85 },
      { z: 1820, over: 130 }, { z: 2280, gap: 100, width: 84 }, { z: 2700, gap: -100, width: 84 },
      { z: 3120, gap: 100, width: 84 }, { z: 3540, gap: -100, width: 84 }, { z: 4020, over: 130 },
      { z: 4480, gap: 100, width: 84 }],
    runway: { x: -40, z: 5480 },
  },
  {
    name: 'Sunset Showdown', destination: 'Crimson Airfield', halfWidth: 330, ceiling: 280, start: START,
    rows: [{ z: 500, gap: 100, width: 85 }, { z: 920, gap: -100, width: 84 }, { z: 1400, over: 130 },
      { z: 1860, gap: 90, width: 84 }, { z: 2280, gap: -90, width: 84 }, { z: 2700, gap: 90, width: 83 },
      { z: 3180, over: 130 }, { z: 3640, gap: -100, width: 83 }, { z: 4060, gap: 90, width: 82 },
      { z: 4480, gap: -90, width: 82 }, { z: 4900, gap: 0, width: 80 }],
    runway: { x: 0, z: 5900 },
  },
];

export const LEVELS_PER_WORLD = 10;
export const WORLD_NAMES = ['Day City', 'Neon Nights', 'Crimson Dusk'] as const;

/** Which world (0-based) the level at `index` belongs to. */
export const worldOf = (index: number): number => Math.floor(index / LEVELS_PER_WORLD);

const COIN_CLEARANCE = 22; // metres from a gap's side to the coin in it: a wing only just fits

/**
 * Where the gold coins hang, from the start to the runway. They are deliberately off the easy line:
 * near alternate sides of the gaps, and alternately high and low.
 */
export function levelCoins(level: Level): Vec3[] {
  const way: Vec3[] = level.rows.map((row, i) => {
    const side = i % 2 ? -1 : 1;
    if ('gap' in row) return [row.gap + side * (row.width / 2 - COIN_CLEARANCE), i % 2 ? 50 : 125, row.z];
    const next = level.rows.slice(i).find((r) => 'gap' in r);
    return [(next && 'gap' in next ? next.gap : 0) + side * 60, row.over + 25, row.z];
  });
  /** A point part of the way from a to b, pushed `dx` sideways and `dy` up or down. */
  const between = (a: Vec3, b: Vec3, t: number, dx: number, dy: number): Vec3 =>
    [a[0] + (b[0] - a[0]) * t + dx, a[1] + (b[1] - a[1]) * t + dy, a[2] + (b[2] - a[2]) * t];
  const last = way[way.length - 1];
  const down: Vec3 = [level.runway.x, 0, level.runway.z];
  return [
    between(level.start, way[0], 0.4, -45, 15), between(level.start, way[0], 0.7, 45, -15),
    ...way.flatMap((p, i) => (i ? [between(way[i - 1], p, 0.5, i % 2 ? 50 : -50, i % 2 ? 35 : -25), p] : [p])),
    between(last, down, 0.3, -40, 0), between(last, down, 0.6, 30, 0),
  ];
}

const ZONE_SCALE = 0.7; // how much narrower the flight zone is than first laid out
/** And the gaps between the towers, by world: Crimson Dusk's were already the tightest, behind the hardest turns. */
const GAP_SCALE = [0.8, 0.8, 0.88];
const ZONE_MARGIN = 30; // metres the zone always leaves outside every gap, coin and the runway

/** A level with a narrower flight zone and narrower gaps, but never so narrow that a gap or coin is outside it. */
function tighten(level: Level, index: number): Level {
  const scale = GAP_SCALE[Math.floor(index / LEVELS_PER_WORLD)];
  const rows = level.rows.map((r) => ('gap' in r ? { ...r, width: Math.round(r.width * scale) } : r));
  const squeezed = { ...level, rows };
  const needed = Math.max(
    ...rows.map((r) => ('gap' in r ? Math.abs(r.gap) + r.width / 2 : 0)),
    ...levelCoins(squeezed).map((c) => Math.abs(c[0])),
    Math.abs(level.runway.x) + STRIP_HALF_WIDTH,
  ) + ZONE_MARGIN;
  return { ...squeezed, halfWidth: Math.round(Math.max(level.halfWidth * ZONE_SCALE, needed)) };
}

export const LEVELS: readonly Level[] = LAYOUT.map((level, i) => tighten(level, i));

const CITY_MAP = new GameMap('City', 'Streets and towers.', 101, {
  level: -99, land: [[104, 106, 112], [96, 98, 104]], far: [100, 104, 108],
  skyTop: [64, 98, 160], horizon: [214, 206, 200], mountains: 0, buildings: [0, 0], trees: 0,
});

const NIGHT_MAP = new GameMap('Night City', 'The towers after dark.', 131, {
  level: -99, land: [[34, 36, 50], [30, 32, 45]], far: [28, 30, 44],
  skyTop: [6, 8, 24], horizon: [52, 40, 82], mountains: 0, buildings: [0, 0], trees: 0,
});

const DUSK_MAP = new GameMap('Dusk City', 'The towers at sunset.', 151, {
  level: -99, land: [[88, 66, 62], [80, 60, 58]], far: [110, 70, 64],
  skyTop: [70, 34, 84], horizon: [250, 140, 84], mountains: 0, buildings: [0, 0], trees: 0,
});

const DEPTH = 40; // north-south size of the row buildings

/** The towers that make up one row. */
function rowBuildings(level: Level, row: Row, rng: Rng): Obj[] {
  const out: Obj[] = [];
  /** Fill x0..x1 side by side, with no space a plane could slip through. */
  const fill = (x0: number, x1: number, height: () => number) => {
    const n = Math.max(1, Math.ceil((x1 - x0) / 60));
    const w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      out.push(makeBuilding(x0 + (i + 0.5) * w, row.z, w, DEPTH, height(), rng.choice(BUILDING_COLORS)));
    }
  };
  const hw = level.halfWidth;
  if ('over' in row) {
    fill(-hw, hw, () => row.over - rng.uniform(0, 15));
  } else {
    const tall = () => level.ceiling + rng.uniform(0, 80);
    fill(-hw, row.gap - row.width / 2, tall);
    fill(row.gap + row.width / 2, hw, tall);
  }
  return out;
}

/** Painted lines: the flight zone's edges and the centre of the avenue. */
function streetPolys(level: Level): Poly[] {
  const out: Poly[] = [];
  const { x: rx, z: rz } = level.runway, far = rz + STRIP_LENGTH, w = STRIP_HALF_WIDTH;
  const end = far + 200;
  const strip = (x: number, half: number, z0: number, z1: number, color: RGB, y = 0.1) => out.push({
    verts: [[x - half, y, z0], [x + half, y, z0], [x + half, y, z1], [x - half, y, z1]], color, normal: null,
  });
  strip(-level.halfWidth, 3, -200, end, [255, 120, 60]);
  strip(level.halfWidth, 3, -200, end, [255, 120, 60]);
  for (let z = -160; z < end; z += 60) strip(0, 1.5, z, z + 30, [235, 215, 120]);
  // The destination runway: dark asphalt, green edges, threshold bars and a centre line.
  strip(rx, w, rz, far, [52, 54, 60], 0.15);
  for (const x of [rx - w, rx + w]) strip(x, 2, rz, far, [77, 255, 160], 0.2);
  for (let x = rx - w + 8; x <= rx + w - 8; x += 9) strip(x, 2.5, rz + 8, rz + 40, [240, 240, 235], 0.2);
  for (let z = rz + 70; z < far - 40; z += 60) strip(rx, 1.2, z, z + 30, [240, 240, 235], 0.2);
  return out;
}

export class CityWorld extends World {
  override readonly runway: Poly[];
  readonly coins: readonly Vec3[];
  /** 0 = day, 1 = night, 2 = dusk. */
  readonly theme: number;
  private readonly rowObjects: Obj[];

  constructor(readonly level: Level) {
    const index = LEVELS.indexOf(level), theme = worldOf(index);
    const map = [CITY_MAP, NIGHT_MAP, DUSK_MAP][theme];
    super(map.seed + index, map);
    this.theme = theme;
    this.runway = streetPolys(level);
    this.coins = levelCoins(level);
    const rng = new Rng(this.seed);
    this.rowObjects = level.rows.flatMap((row) => rowBuildings(level, row, rng));
  }

  /** The row towers in this chunk, plus skyline scenery outside the flight zone. */
  protected override generate(cx: number, cz: number): Obj[] {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const inChunk = (o: Obj) => Math.floor(o.center[0] / CHUNK) === cx && Math.floor(o.center[2] / CHUNK) === cz;
    const objs = this.rowObjects.filter(inChunk);
    const rng = new Rng(hashSeed(this.seed, cx, cz));
    const margin = this.level.halfWidth + 70;
    for (let i = 0; i < 55; i++) {
      const x = x0 + rng.uniform(0, CHUNK), z = z0 + rng.uniform(0, CHUNK);
      const sx = rng.uniform(25, 60), sz = rng.uniform(25, 60), h = rng.uniform(25, 170);
      const color = rng.choice(BUILDING_COLORS);
      if (Math.abs(x) > margin) objs.push(makeBuilding(x, z, sx, sz, h, color));
    }
    return objs;
  }
}
