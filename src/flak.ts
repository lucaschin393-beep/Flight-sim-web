/** City Run's anti-aircraft guns: where they stand in a level. No DOM or WebGL. */
import type { Level } from './levels';
import type { Vec3 } from './vec';

/** Ids of the guns, kept clear of the traffic's ids so both can share one set of things shot down. */
export const BATTERY_ID = 1000;
const EDGE_INSET = 25; // metres in from the side of the flight zone
export const BATTERY_HEIGHT = 2.5; // the turret's pivot above the ground

/**
 * Where the anti-aircraft guns stand: on the ground halfway between rows of towers, in from
 * alternate sides of the flight zone, spread out along the level. `count` guns, or fewer on a short level.
 */
export function batterySites(level: Level, count: number): Vec3[] {
  const spots = level.rows.slice(0, -1).map((row, i) => (row.z + level.rows[i + 1].z) / 2);
  const n = Math.min(count, spots.length);
  return Array.from({ length: n }, (_, k) => {
    const z = spots[Math.floor(((k + 0.5) * spots.length) / n)];
    const side = k % 2 ? -1 : 1;
    return [side * (level.halfWidth - EDGE_INSET), BATTERY_HEIGHT, z] as Vec3;
  });
}
