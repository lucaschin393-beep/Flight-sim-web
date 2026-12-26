/** On-screen coaching: the free flight tutorial, and tips for the first City Run level. */
import type { Status } from './hud';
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
  return 'Hold F to shoot the gold coins and collect them. Fly through the gap between the towers.';
}

const STEPS = ['turn', 'pitch', 'throttle', 'gear', 'slow', 'land', 'takeoff', 'raise'] as const;

/** The free flight tutorial: one skill at a time, moving on once you have done it. */
export class FlightTutorial {
  static readonly STEP_COUNT = STEPS.length;
  private index = 0;
  private startThrottle: number | null = null;
  private parked = false;
  private sawGearDown = false;

  get step(): number {
    return this.index + 1;
  }

  get finished(): boolean {
    return this.index >= STEPS.length;
  }

  /** Call every frame that the game is running. */
  update(plane: Plane, status: Status | null): void {
    const crashed = status !== null && !status.text.startsWith('Landed');
    switch (STEPS[this.index]) {
      case 'turn':
        if (Math.abs(plane.roll) > 0.35) this.index++;
        break;
      case 'pitch':
        if (Math.abs(plane.pitch) > 0.12) this.index++;
        break;
      case 'throttle':
        this.startThrottle ??= plane.throttle;
        if (Math.abs(plane.throttle - this.startThrottle) > 0.2) this.index++;
        break;
      case 'gear':
        if (plane.gearDown) this.index++;
        break;
      case 'slow':
        if (plane.speed < plane.spec.landSpeed) this.index++;
        break;
      case 'land':
        if (status?.text.startsWith('Landed')) this.index++;
        break;
      case 'takeoff':
        // Only counts if you left the ground from a standstill there, not by restarting in the air.
        if (crashed) this.parked = false;
        else if (status === null && plane.onGround) this.parked = true;
        else if (status === null && this.parked && plane.altitude > 20) this.index++;
        break;
      case 'raise':
        // The gear has to be seen down first: restarting after a crash puts it up for you.
        if (crashed) this.sawGearDown = false;
        else if (plane.gearDown) this.sawGearDown = true;
        else if (status === null && this.sawGearDown) this.index++;
        break;
    }
  }

  /** What to do now. */
  tip(plane: Plane, status: Status | null): string {
    if (status && !status.text.startsWith('Landed')) return 'That was a crash. Press R to try again.';
    const step = STEPS[this.index];
    if ((step === 'slow' || step === 'land') && !plane.gearDown) return 'Press G to lower the landing gear again.';
    switch (step) {
      case 'turn': return 'Hold A or D to bank and turn. Let go and the wings level out.';
      case 'pitch': return 'Hold S to climb, or W to dive.';
      case 'throttle': return 'Change your power: Shift or E for more, Ctrl or Q for less.';
      case 'gear': return 'Press G to lower the landing gear.';
      case 'raise':
        if (status) return 'Press R, take off, then press G to raise your landing gear.';
        if (plane.onGround) return 'Take off, then press G to raise your landing gear.';
        return plane.gearDown ? 'You are airborne: press G to raise your landing gear.'
          : 'Press G to lower the gear, then G again to raise it.';
      case 'slow': return 'Slow down for landing: cut the throttle and hold B to brake.';
      case 'land':
        if (plane.speed >= plane.spec.landSpeed) return 'Too fast to land: cut the throttle and hold B.';
        return 'Land on dry ground: descend gently with W, then level out before touching down.';
      default:
        if (status) return 'Nice landing! Press R to carry on from here.';
        if (!plane.onGround) return this.parked ? 'Airborne! Keep climbing.' : 'Land again, then press R, to practise a takeoff.';
        return `Hold Shift for power, then pull back with S above ${Math.trunc(plane.spec.rotateSpeed * 3.6)} km/h.`;
    }
  }
}
