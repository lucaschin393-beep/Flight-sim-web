/** City Run's airliners: the free starter and the better ones bought with coins. */
import { Aircraft } from './aircraft';
import type { AircraftOptions } from './aircraft';
import { airlinerMesh } from './meshes';
import type { Model, Poly } from './meshes';
import type { RGB, Vec3 } from './vec';

export interface CityPlane {
  spec: Aircraft;
  price: number; // coins; 0 = owned from the start
  blurb: string;
}

/** The airliner model in a new tail colour, shrunk by `s` so it fits between the towers. */
function liner(accent: RGB, s: number): Model {
  const model = airlinerMesh(accent);
  const shrink = (polys: Poly[]): Poly[] =>
    polys.map((p) => ({ ...p, verts: p.verts.map((v) => v.map((c) => c * s) as unknown as Vec3) }));
  return { body: shrink(model.body), gear: shrink(model.gear) };
}

function cityAircraft(name: string, accent: RGB, s: number,
                      handling: Omit<AircraftOptions, 'model' | 'engine' | 'wingZone'>): Aircraft {
  return new Aircraft(name, {
    ...handling,
    model: liner(accent, s), engine: 'airliner', wingZone: [3.0 * s, -8.5 * s, 3.6 * s],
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
    price: 1000, blurb: 'The best: sharpest turns, easiest landings',
    spec: cityAircraft('Aurora Flagship', [222, 170, 40], 0.65, {
      minSpeed: 30, maxSpeed: 110, stallSpeed: 23, drag: 0.0004, landSpeed: 70,
      pitchRate: 0.95, rollRate: 2.1, controlSpeed: 52, turnFactor: 2.5, maxTurnRate: 1.0, maxRoll: 1.3,
    }),
  },
];

/** Coins for landing level number `level` (1-based): more the first time. */
export const reward = (level: number, firstTime: boolean): number => level * (firstTime ? 100 : 25);
