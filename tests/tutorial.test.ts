import { describe, expect, it } from 'vitest';
import { Game } from '../src/game';
import type { Controls } from '../src/game';
import type { Sounds } from '../src/sound';

const silent = new Proxy({}, { get: () => () => {} }) as Sounds;

function setup() {
  const seen = { count: 0 };
  const game = new Game(silent, () => {}, { load: () => 0, save: () => {}, tutorialSeen: () => { seen.count++; } });
  game.startTutorial();
  return { game, seen };
}

const fly = (game: Game, seconds: number, c: Partial<Controls> = {}) => {
  for (let i = 0; i < seconds * 60; i++) game.update(1 / 60, { pitch: 0, roll: 0, throttle: 0, brake: false, ...c });
};
const step = (game: Game) => game.tutorialState?.step;

describe('free flight tutorial', () => {
  it('moves on as each skill is used, through landing and takeoff', () => {
    const { game, seen } = setup();
    const p = game.plane;
    fly(game, 0.5);
    expect(step(game)).toBe(1);
    fly(game, 1, { roll: 1 });
    expect(step(game)).toBe(2);
    fly(game, 0.5, { pitch: 1 });
    expect(step(game)).toBe(3);
    fly(game, 1, { throttle: -1 });
    expect(step(game)).toBe(4);
    game.toggleGear();
    fly(game, 0.1);
    expect(step(game)).toBe(5);
    p.speed = p.spec.landSpeed - 5;
    fly(game, 0.1);
    expect(step(game)).toBe(6);

    p.pos = [0, p.spec.groundClearance + 0.01, 0];
    p.pitch = -0.03;
    p.roll = 0;
    p.gear = 1;
    p.speed = 45;
    fly(game, 0.1);
    expect(game.status?.text).toBe('Landed safely!');
    expect(step(game)).toBe(7);

    game.restart();
    fly(game, 0.5);
    expect(p.onGround).toBe(true);
    fly(game, 7, { throttle: 1 });
    fly(game, 3, { throttle: 1, pitch: 0.4 });
    fly(game, 5, { throttle: 1 });
    expect(game.tutorialState?.tip).toContain('raise your landing gear');
    expect(seen.count).toBe(0);
    game.toggleGear();
    fly(game, 0.1);
    expect(game.tutorialState).toBeNull();
    expect(seen.count).toBe(1);
  });

  it('can be skipped and replayed', () => {
    const { game, seen } = setup();
    game.toggleTutorial();
    expect(game.tutorialState).toBeNull();
    expect(seen.count).toBe(1);
    game.toggleTutorial();
    expect(step(game)).toBe(1);
  });

  it('waits while you are in City Run', () => {
    const { game } = setup();
    game.toggleCityRun();
    expect(game.tutorialState).toBeNull();
    fly(game, 1, { roll: 1 });
    game.toggleCityRun();
    expect(step(game)).toBe(1);
  });

  it('does not count restarting in the air as a takeoff', () => {
    const { game } = setup();
    const tutorial = (game as unknown as { tutorial: { index: number } }).tutorial;
    tutorial.index = 6;
    fly(game, 0.5);
    expect(step(game)).toBe(7);
  });
});
