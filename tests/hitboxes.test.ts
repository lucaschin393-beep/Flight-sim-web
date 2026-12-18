import { describe, expect, it } from 'vitest';
import { Game } from '../src/game';
import { HITBOX_COLORS, collectHitboxes } from '../src/hitboxes';
import { LEVELS } from '../src/levels';
import { Plane } from '../src/plane';
import type { Sounds } from '../src/sound';
import type { Vec3 } from '../src/vec';
import { World } from '../src/world';

const silent = new Proxy({}, { get: () => () => {} }) as Sounds;

describe('hitbox view', () => {
  it('draws each obstacle exactly where its collision check says it is', () => {
    const world = new World();
    const objs = world.nearbyObjects([0, 0, 0]).filter((o) => o.shape);
    expect(objs.some((o) => o.shape!.kind === 'box')).toBe(true);
    expect(objs.some((o) => o.shape!.kind === 'cone')).toBe(true);
    for (const o of objs) {
      const s = o.shape!;
      if (s.kind === 'box') {
        const inside: Vec3 = [s.x + s.sx / 2 - 0.1, s.h - 0.1, s.z - s.sz / 2 + 0.1];
        expect(o.hit!(inside)).toBe(true);
        expect(o.hit!([s.x + s.sx / 2 + 0.1, 1, s.z])).toBe(false);
        expect(o.hit!([s.x, s.h + 0.1, s.z])).toBe(false);
      } else {
        expect(o.hit!([s.x, s.height * 0.98, s.z])).toBe(true); // just under the tip
        expect(o.hit!([s.x + s.radius * 0.95, 0.01, s.z])).toBe(true); // just inside the base
        expect(o.hit!([s.x + s.radius * 1.05, 0.01, s.z])).toBe(false);
      }
    }
  });

  it('marks your body, wing and wheel points in their own colours', () => {
    const plane = new Plane();
    plane.gear = 1;
    const { dots } = collectHitboxes({ plane, world: new World(), traffic: [], coins: [], level: null, guns: false });
    expect(dots.length).toBe(plane.collisionPoints().length);
    for (const color of [HITBOX_COLORS.body, HITBOX_COLORS.wing, HITBOX_COLORS.wheels]) {
      expect(dots.some((d) => d.color === color)).toBe(true);
    }
  });

  it('shows other planes, coins and the runway in a City Run, and is off until switched on', () => {
    const game = new Game(silent, () => {}, { load: () => 30, save: () => {} });
    expect(game.hitboxInput).toBeNull();
    game.toggleHitboxes();
    game.startLevel(20);
    const { lines } = collectHitboxes(game.hitboxInput!);
    for (const color of [HITBOX_COLORS.traffic, HITBOX_COLORS.shield, HITBOX_COLORS.coin, HITBOX_COLORS.runway, HITBOX_COLORS.solid]) {
      expect(lines.some((l) => l.color === color)).toBe(true);
    }
    // The runway box covers the strip a landing must touch.
    const runway = lines.filter((l) => l.color === HITBOX_COLORS.runway).flatMap((l) => [l.a, l.b]);
    expect(Math.min(...runway.map((p) => p[2]))).toBe(LEVELS[20].runway.z);
    game.toggleHitboxes();
    expect(game.hitboxInput).toBeNull();
  });
});
