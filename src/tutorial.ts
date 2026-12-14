/** The on-screen coaching for the first City Run level: what to do next, given where the plane is. */
import type { Level } from './levels';
import type { Plane } from './plane';

export interface Practised {
  roll: boolean;
  pitch: boolean;
}

export function tutorialTip(level: Level, plane: Plane, done: Practised): string {
  const z = plane.pos[2];
  const first = level.rows[0].z, last = level.rows[level.rows.length - 1].z;
  if (z > last + 40) {
    if (!plane.gearDown) return 'Towers cleared! Press G to lower the landing gear.';
    if (plane.speed >= plane.spec.landSpeed) return 'Too fast to land: hold Ctrl or Q to cut the throttle, and hold B to brake.';
    if (plane.altitude > 30) return 'Line up with the green runway and hold W gently to descend.';
    return 'Almost down: level the wings, and ease back with S to touch down softly.';
  }
  if (z > first) return 'Steer through each gap. Make small, early turns.';
  if (!done.roll) return 'Hold A or D to bank and turn. Let go and the wings level out.';
  if (!done.pitch) return 'Tap S to climb and W to dive, then level off.';
  return 'Fly through the gap between the towers, and stay inside the orange lines.';
}
