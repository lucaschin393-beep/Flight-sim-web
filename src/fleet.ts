/** City Run's airliners: the free starter and the better ones bought with coins. */
import { Aircraft } from './aircraft';
import type { AircraftOptions } from './aircraft';
import { airlinerMesh, box, gunPod } from './meshes';
import type { Model, Poly } from './meshes';
import type { RGB, Vec3 } from './vec';

export interface CityPlane {
  spec: Aircraft;
  price: number; // coins; 0 = owned from the start
  blurb: string;
}

/** Where the gun pods hang under the wings, before shrinking: [x, y, muzzle z]. */
const GUN_X = 9.1, GUN_Y = -2.3, MUZZLE_Z = 2.4;
/** The missiles under the wings, before shrinking, outer pair first: [x, y, z of the middle]. */
const PYLONS: readonly Vec3[] = [[14.0, -1.0, -5.6], [-14.0, -1.0, -5.6], [11.6, -1.3, -5.0], [-11.6, -1.3, -5.0]];
const MISSILE_LENGTH = 4.0;
const POD: RGB = [150, 156, 166], BARREL: RGB = [30, 30, 34];

/** The airliner model in a new tail colour with a gun under each wing, shrunk by `s` so it fits between the towers. */
function liner(accent: RGB, s: number): Model {
  const model = airlinerMesh(accent);
  for (const side of [1, -1]) model.body.push(...gunPod(side * GUN_X, GUN_Y, -7.2, 0.4, MUZZLE_Z, 0.8, POD, BARREL, -0.4));
  // The launch rails stay on the wing after the missiles have gone (the missiles are drawn separately).
  for (const [x, y, z] of PYLONS) model.body.push(...box(x, y + 0.65, z + 0.6, 0.16, 0.9, MISSILE_LENGTH * 0.5, BARREL));
  const shrink = (polys: Poly[]): Poly[] =>
    polys.map((p) => ({ ...p, verts: p.verts.map((v) => v.map((c) => c * s) as unknown as Vec3) }));
  return { body: shrink(model.body), gear: shrink(model.gear) };
}

function cityAircraft(name: string, accent: RGB, s: number,
                      handling: Omit<AircraftOptions, 'model' | 'engine' | 'wingZone'>): Aircraft {
  return new Aircraft(name, {
    ...handling,
    model: liner(accent, s), engine: 'airliner',
    pylons: PYLONS.map((p) => p.map((c) => c * s) as unknown as Vec3), missileLength: MISSILE_LENGTH * s,
    guns: [[GUN_X * s, GUN_Y * s, MUZZLE_Z * s], [-GUN_X * s, GUN_Y * s, MUZZLE_Z * s]], wingZone: [3.0 * s, -8.5 * s, 3.6 * s],
    groundClearance: 3.4 * s, chaseDistance: 52 * s, chaseHeight: 15 * s, eye: [2.2 * s, 14 * s],
    maxPitch: 0.7, bankNoseDrop: 0.3,
  });
}

export const CITY_FLEET: readonly CityPlane[] = [
  {
    price: 0, blurb: 'Small and steady, but slow to turn',
    spec: cityAircraft('Pigeon Commuter', [40, 80, 170], 0.55, {
      minSpeed: 34, maxSpeed: 95, stallSpeed: 26, drag: 0.0004, landSpeed: 52,
      pitchRate: 0.65, rollRate: 1.25, controlSpeed: 60, turnFactor: 1.65, maxTurnRate: 0.62, maxRoll: 1.05,
    }),
  },
  {
    price: 200, blurb: 'Rolls and turns faster',
    spec: cityAircraft('Swift Regional Jet', [30, 140, 110], 0.6, {
      minSpeed: 34, maxSpeed: 100, stallSpeed: 26, drag: 0.0004, landSpeed: 57,
      pitchRate: 0.7, rollRate: 1.4, controlSpeed: 58, turnFactor: 1.8, maxTurnRate: 0.7, maxRoll: 1.1,
    }),
  },
  {
    price: 500, blurb: 'Agile, and can touch down faster',
    spec: cityAircraft('Meridian Jetliner', [190, 40, 60], 0.65, {
      minSpeed: 32, maxSpeed: 105, stallSpeed: 25, drag: 0.0004, landSpeed: 63,
      pitchRate: 0.8, rollRate: 1.7, controlSpeed: 55, turnFactor: 2.1, maxTurnRate: 0.85, maxRoll: 1.2,
    }),
  },
  {
    price: 1000, blurb: 'Sharp turns and easy landings',
    spec: cityAircraft('Aurora Flagship', [222, 170, 40], 0.65, {
      minSpeed: 30, maxSpeed: 110, stallSpeed: 23, drag: 0.0004, landSpeed: 70,
      pitchRate: 0.95, rollRate: 2.1, controlSpeed: 52, turnFactor: 2.5, maxTurnRate: 1.0, maxRoll: 1.3,
    }),
  },
  {
    price: 1500, blurb: 'Tiny: slips through gaps the others scrape',
    spec: cityAircraft('Hummingbird Shuttle', [130, 60, 180], 0.42, {
      minSpeed: 28, maxSpeed: 95, stallSpeed: 21, drag: 0.00045, landSpeed: 62,
      pitchRate: 1.0, rollRate: 2.3, controlSpeed: 48, turnFactor: 2.5, maxTurnRate: 1.05, maxRoll: 1.3,
    }),
  },
  {
    price: 2200, blurb: 'Fast: for beating your best times',
    spec: cityAircraft('Comet Express', [240, 110, 20], 0.55, {
      minSpeed: 32, maxSpeed: 135, stallSpeed: 24, drag: 0.0004, landSpeed: 75,
      pitchRate: 1.0, rollRate: 2.6, controlSpeed: 55, turnFactor: 3.0, maxTurnRate: 1.2, maxRoll: 1.35,
    }),
  },
  {
    price: 3000, blurb: 'The ultimate: small, sharp and forgiving',
    spec: cityAircraft('Phoenix Royale', [20, 20, 30], 0.45, {
      minSpeed: 26, maxSpeed: 120, stallSpeed: 19, drag: 0.00045, landSpeed: 80,
      pitchRate: 1.1, rollRate: 2.8, controlSpeed: 45, turnFactor: 3.0, maxTurnRate: 1.25, maxRoll: 1.35,
    }),
  },
];

/** What one gold coin in the air is worth, and its size: the plane takes it from half its reach away. */
export const COIN_VALUE = 20;
export const COIN_RADIUS = 4;
