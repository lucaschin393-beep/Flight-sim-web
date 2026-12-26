/** On-screen display drawn on a 2D canvas above the 3D view: flight data, help and the cockpit frame. */
import * as cfg from './config';
import { MISSILES } from './combat';
import { HITBOX_COLORS } from './hitboxes';
import type { Plane } from './plane';
import type { RGB } from './vec';

const INK = '#ffffff';
const GOOD = 'rgb(120,230,140)';
const WARN = 'rgb(255,190,60)';
const BAD = 'rgb(255,90,80)';
const SHADOW = 'rgb(20,28,40)';

const HELP = [
  'W / S   nose down / up',
  'A / D   bank left / right',
  'Shift / Ctrl (or E / Q, Up / Down)   throttle up / down',
  'G   landing gear up / down',
  'B (hold)   air brake - slows you down',
  'C or 1-8   change aircraft',
  'N or F1-F5   change map',
  'L   City Run levels on / off (N: unlocked levels)',
  'Space or Esc   pause / resume',
  'P   change view      R   restart',
  'M   mute sound       H   hide help',
  'K   show / hide hitboxes',
  'T   skip / replay the tutorial',
  'V   City Run hangar (buy planes)',
  'O   City Run: switch world',
  'F (hold)   shoot (City Run: coins and enemies)',
  'X   fire a missile (locks on to the enemy in the red diamond)',
];

type Anchor = 'topleft' | 'topright' | 'midtop';

export interface Status {
  text: string;
  color: RGB;
  /** Replaces the usual "press R" line. */
  hint?: string;
}

/** City Run progress, shown while a level is being flown. */
export interface LevelState {
  coins: number;
  warning: number | null; // metres to oncoming traffic on your line
  guns: { hull: number; max: number; missiles: number } | null; // Worlds 2 and 3
  incoming?: number | null; // metres to the nearest enemy missile coming for you
  taken: number; // gold coins picked up on this flight
  total: number;
  world: number;
  worldName: string;
  number: number;
  count: number;
  name: string;
  destination: string;
  time: number;
  distance: number; // metres north to the runway
  offset: number; // metres the runway is to the right (negative = left)
  approach: boolean; // past the last row of towers
  tip: string | null; // tutorial coaching
  edge: number; // metres to the nearest side wall
  headroom: number; // metres to the ceiling
}

export interface HangarState {
  coins: number;
  planes: { name: string; blurb: string; price: number; owned: boolean; selected: boolean }[];
}

/** The numbers and flags the HUD shows each frame. */
export interface HudState {
  plane: Plane;
  viewName: string;
  mapName: string;
  status: Status | null;
  paused: boolean;
  firstPerson: boolean;
  /** Where your guns point, on screen (Worlds 2 and 3). */
  crosshair: { x: number; y: number } | null;
  /** The enemy a missile would lock on to, on screen. */
  lock?: { x: number; y: number } | null;
  flash: number; // 0..1 white-out after an explosion
  level: LevelState | null;
  tutorial: { step: number; count: number; tip: string } | null;
  hangar: HangarState | null;
  hitboxes: boolean;
}

const rgb = (c: RGB): string => `rgb(${c[0]},${c[1]},${c[2]})`;
const int = (v: number): number => Math.trunc(v);
const signed = (v: number): string => {
  const n = int(v);
  return (n >= 0 ? '+' : '-') + Math.abs(n);
};
const pad = (v: number, width: number): string => String(v).padStart(width, ' ');

export class Hud {
  showHelp = true;
  private notice = '';
  private noticeUntil = 0;
  private w = 0;
  private h = 0;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** Call whenever the canvas size (in CSS pixels) changes. */
  resize(width: number, height: number): void {
    this.w = width;
    this.h = height;
  }

  notify(text: string, seconds = 2.5): void {
    this.notice = text;
    this.noticeUntil = performance.now() + seconds * 1000;
  }

  private text(text: string, x: number, y: number, size: 'small' | 'font' | 'big', color: string = INK,
                anchor: Anchor = 'topleft'): void {
    const c = this.ctx;
    c.font = `bold ${size === 'big' ? 38 : size === 'font' ? 18 : 15}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    c.textBaseline = 'top';
    c.textAlign = anchor === 'topleft' ? 'left' : anchor === 'topright' ? 'right' : 'center';
    c.fillStyle = SHADOW;
    c.fillText(text, x + 2, y + 2);
    c.fillStyle = color;
    c.fillText(text, x, y);
  }

  /** A red diamond round the enemy a missile would chase. */
  private lockAt(x: number, y: number): void {
    const c = this.ctx, r = 22;
    for (const [color, width] of [[SHADOW, 4], ['rgba(255,70,60,0.95)', 2]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath();
      c.stroke();
    }
    this.text('LOCK', x, y + r + 4, 'small', 'rgb(255,90,80)', 'midtop');
  }

  /** The gunsight: a ring with four ticks where your bullets will fly. */
  private crosshairAt(x: number, y: number): void {
    const c = this.ctx;
    for (const [color, width] of [[SHADOW, 4], ['rgba(140,255,170,0.95)', 2]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.arc(x, y, 14, 0, Math.PI * 2);
      c.moveTo(x - 26, y); c.lineTo(x - 8, y);
      c.moveTo(x + 8, y); c.lineTo(x + 26, y);
      c.moveTo(x, y - 26); c.lineTo(x, y - 8);
      c.moveTo(x, y + 8); c.lineTo(x, y + 26);
      c.stroke();
    }
    c.fillStyle = 'rgba(140,255,170,0.95)';
    c.fillRect(x - 1.5, y - 1.5, 3, 3);
  }

  /** A simple canopy frame and dashboard for the first-person view. */
  private cockpit(sight: boolean): void {
    const c = this.ctx, w = this.w, h = this.h;
    const poly = (pts: [number, number][], fill: string) => {
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    const frame = 'rgb(34,38,46)';
    poly([[0, h], [0, h - 120], [w * 0.3, h - 70], [w * 0.7, h - 70], [w, h - 120], [w, h]], frame);
    poly([[0, h], [0, h - 60], [w * 0.35, h - 40], [w * 0.65, h - 40], [w, h - 60], [w, h]], 'rgb(24,27,33)');
    poly([[0, 0], [70, 0], [0, h - 120]], frame);
    poly([[w, 0], [w - 70, 0], [w, h - 120]], frame);
    c.fillStyle = frame;
    c.fillRect(0, 0, w, 14);
    if (!sight) return;
    // gunsight
    const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
    c.strokeStyle = '#fff';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(cx, cy, 18, 0, Math.PI * 2);
    c.moveTo(cx - 30, cy); c.lineTo(cx - 8, cy);
    c.moveTo(cx + 8, cy); c.lineTo(cx + 30, cy);
    c.stroke();
  }

  draw(s: HudState): void {
    const c = this.ctx, w = this.w, h = this.h;
    c.clearRect(0, 0, w, h);
    const plane = s.plane;
    if (s.flash > 0) {
      c.fillStyle = `rgba(255,240,200,${(220 / 255) * s.flash})`;
      c.fillRect(0, 0, w, h);
    }
    if (s.firstPerson && !(s.status && s.status.text.startsWith('CRASHED'))) this.cockpit(!s.crosshair);
    if (s.crosshair && !s.paused) this.crosshairAt(s.crosshair.x, s.crosshair.y);
    if (s.lock && !s.paused) this.lockAt(s.lock.x, s.lock.y);

    const kmh = plane.speed * 3.6;
    this.text(`SPD ${pad(int(kmh), 3)} km/h    ALT ${pad(int(plane.altitude), 4)} m    HDG ${String(int(plane.headingDegrees)).padStart(3, '0')}    VS ${signed(plane.verticalSpeed)} m/s`, 16, 12, 'font');
    this.text(`View: ${s.viewName}  (P to change)`, w - 16, 12, 'font', INK, 'topright');
    this.text(`${plane.spec.name}  (${s.level ? 'V for hangar' : 'C to change'})`, w - 16, 36, 'font', INK, 'topright');
    if (s.level) this.levelPanel(s.level, s.status === null);
    else this.text(`Map: ${s.mapName}  (N to change)`, w - 16, 60, 'font', INK, 'topright');

    // throttle bar
    const bx = 16, by = h - 40, bw = 200, bh = 16;
    c.fillStyle = SHADOW;
    c.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    c.fillStyle = 'rgb(60,70,84)';
    c.fillRect(bx, by, bw, bh);
    c.fillStyle = 'rgb(90,200,120)';
    c.fillRect(bx, by, Math.floor(bw * plane.throttle), bh);
    this.text('THROTTLE', bx + bw + 10, by, 'small');

    this.gearIndicator(plane);
    if (performance.now() < this.noticeUntil) this.text(this.notice, Math.floor(w / 2), h - 70, 'font', WARN, 'midtop');
    if (plane.onGround) {
      this.text(`ON GROUND  Shift = throttle, A/D steer, B brakes; pull back (S) above ${int(plane.spec.rotateSpeed * 3.6)} km/h`,
        Math.floor(w / 2), h - 100, 'font', WARN, 'midtop');
    }
    if (plane.gearDown && !plane.onGround) {
      this.landingPanel(plane);
    } else if (!plane.onGround && (s.level ? s.level.approach
      : plane.altitude < 150 && plane.speed < plane.spec.landSpeed * 1.8)) {
      this.text('LANDING GEAR UP - press G', 16, h - 168, 'font', WARN);
    }

    if (plane.wingLost) this.text(`${plane.wingLost.toUpperCase()} WING LOST!`, Math.floor(w / 2), 140, 'big', BAD, 'midtop');
    if (plane.stalled) this.text('STALL - nose down!', Math.floor(w / 2), 90, 'big', WARN, 'midtop');

    if (this.showHelp) HELP.forEach((line, i) => this.text(line, 16, 48 + i * 20, 'small'));

    if (s.status) {
      this.text(s.status.text, Math.floor(w / 2), Math.floor(h / 2) - 40, 'big', rgb(s.status.color), 'midtop');
      const again = s.status.hint
        ?? (s.status.text.startsWith('Landed') ? 'Press R to take off from here' : 'Press R to fly again');
      this.text(again, Math.floor(w / 2), Math.floor(h / 2) + 20, 'font', INK, 'midtop');
    }

    if (s.tutorial) {
      const t = s.tutorial;
      this.tipBox(`TUTORIAL ${t.step}/${t.count}  -  press T to skip`, t.tip);
    }

    if (s.hitboxes && !s.hangar) this.hitboxLegend();

    if (s.hangar) {
      this.hangarPanel(s.hangar);
      // messages ("not enough coins") go on top of the hangar
      if (performance.now() < this.noticeUntil) this.text(this.notice, Math.floor(w / 2), h - 40, 'font', WARN, 'midtop');
    } else if (s.paused) {
      c.fillStyle = `rgba(10,16,28,${120 / 255})`;
      c.fillRect(0, 0, w, h);
      this.text('PAUSED', Math.floor(w / 2), Math.floor(h / 2) - 40, 'big', INK, 'midtop');
      this.text('Press Space to resume', Math.floor(w / 2), Math.floor(h / 2) + 20, 'font', INK, 'midtop');
    }
  }

  private levelPanel(l: LevelState, flying: boolean): void {
    const x = this.w - 16, mid = Math.floor(this.w / 2);
    this.text(`World ${l.world}, level ${l.number}/${l.count}: ${l.name}  (L to leave)`, x, 60, 'font', INK, 'topright');
    this.text(`Destination: ${l.destination}`, x, 84, 'font', GOOD, 'topright');
    const side = Math.abs(l.offset) < 15 ? 'ahead' : `${int(Math.abs(l.offset))} m ${l.offset > 0 ? 'right' : 'left'}`;
    const to = l.distance > 0 ? `${int(l.distance)} m to the runway` : 'Over the runway';
    this.text(`${to}  |  ${side}`, x, 108, 'small', INK, 'topright');
    this.text(`Time ${l.time.toFixed(1)} s`, x, 130, 'small', INK, 'topright');
    this.text(`Coins: ${l.coins}  (${l.taken}/${l.total} here)`, x, 152, 'font', WARN, 'topright');
    if (l.guns) {
      const bar = '\u25a0'.repeat(l.guns.hull) + '\u25a1'.repeat(l.guns.max - l.guns.hull);
      this.text(`Hull ${bar}   F to shoot`, x, 176, 'font', l.guns.hull <= 2 ? BAD : GOOD, 'topright');
      const racks = '\u25b2'.repeat(l.guns.missiles) + '\u25b3'.repeat(MISSILES - l.guns.missiles);
      this.text(`Missiles ${racks}   X to fire`, x, 200, 'font', l.guns.missiles ? GOOD : BAD, 'topright');
    }
    if (!flying) return;
    if (l.tip) this.tipBox('TUTORIAL', l.tip);
    if (l.incoming != null) {
      this.text(`MISSILE INCOMING  ${int(l.incoming)} m - turn hard!`, mid, 96, 'big', BAD, 'midtop');
    }
    if (l.warning !== null) this.text(`TRAFFIC AHEAD  ${int(l.warning)} m - move over!`, mid, 140, 'big', WARN, 'midtop');
    if (l.edge < 60) this.text('EDGE OF FLIGHT ZONE - turn back!', mid, 190, 'font', BAD, 'midtop');
    if (l.headroom < 35) this.text('TOO HIGH - nose down!', mid, 214, 'font', BAD, 'midtop');
  }

  /** The tutorial's current instruction, boxed near the bottom of the screen. */
  private tipBox(title: string, tip: string): void {
    const c = this.ctx, mid = Math.floor(this.w / 2), y = this.h - 190;
    c.font = 'bold 18px system-ui, -apple-system, "Segoe UI", sans-serif';
    const half = c.measureText(tip).width / 2 + 16;
    c.fillStyle = 'rgba(10,16,28,0.75)';
    c.fillRect(mid - half, y - 30, half * 2, 62);
    this.text(title, mid, y - 22, 'small', GOOD, 'midtop');
    this.text(tip, mid, y, 'font', INK, 'midtop');
  }

  private hangarPanel(h: HangarState): void {
    const c = this.ctx, mid = Math.floor(this.w / 2), rows = h.planes.length;
    const step = Math.min(56, Math.floor((this.h - 190) / rows)); // fit short windows
    const top = Math.max(8, Math.floor((this.h - 150 - rows * step) / 2));
    c.fillStyle = 'rgba(10,16,28,0.94)';
    c.fillRect(0, 0, this.w, this.h);
    this.text('HANGAR', mid, top, 'big', INK, 'midtop');
    this.text(`You have ${h.coins} coins. Shoot gold coins in City Run to earn more.`, mid, top + 50, 'font', WARN, 'midtop');
    h.planes.forEach((p, i) => {
      const y = top + 90 + i * step;
      const state = p.selected ? 'FLYING' : p.owned ? 'owned' : `${p.price} coins`;
      const color = p.selected ? GOOD : p.owned || h.coins >= p.price ? INK : 'rgb(140,148,164)';
      this.text(`${i + 1}   ${p.name}  -  ${state}`, mid, y, 'font', color, 'midtop');
      this.text(p.blurb, mid, y + 21, 'small', color, 'midtop');
    });
    this.text(`Press 1-${rows} to fly or buy (restarts the level)   -   V to close`, mid, top + 96 + rows * step, 'small', INK, 'midtop');
  }

  /** What each hitbox colour means, above the button. */
  private hitboxLegend(): void {
    const rows: [string, RGB][] = [
      ['Your body: crash', HITBOX_COLORS.body], ['Your wings: snap off', HITBOX_COLORS.wing],
      ['Your wheels', HITBOX_COLORS.wheels], ['Buildings, hills, trees', HITBOX_COLORS.solid],
      ['Other planes / bullet target', HITBOX_COLORS.traffic], ['Enemy bullets hit you', HITBOX_COLORS.shield],
      ['Coin (shoot it)', HITBOX_COLORS.coin], ['Runway (City Run)', HITBOX_COLORS.runway],
    ];
    const bottom = this.h - 104;
    rows.forEach(([text, color], i) => this.text(text, this.w - 16, bottom - (rows.length - i) * 19, 'small', rgb(color), 'topright'));
  }

  private gearIndicator(plane: Plane): void {
    let text = 'GEAR MOVING', color = WARN;
    if (plane.gearLockedDown) [text, color] = ['GEAR DOWN', GOOD];
    else if (plane.gear <= 0) [text, color] = ['GEAR UP', INK];
    this.text(text, this.w - 16, this.h - 36, 'small', color, 'topright');
  }

  /** What this aircraft needs to land, with live values coloured green when met. */
  private landingPanel(plane: Plane): void {
    const spec = plane.spec;
    const x = 16, y = this.h - 140;
    const fast = plane.speed >= spec.landSpeed;
    const sink = -plane.verticalSpeed;
    const rows: [string, string][] = [
      [`LANDING  speed under ${int(spec.landSpeed * 3.6)} km/h  (now ${int(plane.speed * 3.6)})`, fast ? WARN : GOOD],
      [`sink under ${cfg.LAND_MAX_SINK} m/s  (now ${int(Math.max(sink, 0))})`, sink >= cfg.LAND_MAX_SINK ? WARN : GOOD],
      ['wings and nose level - dry land only', INK],
    ];
    rows.forEach(([text, color], i) => this.text(text, x, y + i * 20, 'small', color));
    if (fast && plane.altitude < 250) this.text('TOO FAST - cut throttle, hold B', x, y - 28, 'font', WARN);
    if (plane.brake > 0.05) this.text('AIR BRAKE', x, y + 66, 'small', WARN);
  }
}
