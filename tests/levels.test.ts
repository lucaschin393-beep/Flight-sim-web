import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/aircraft';
import { Game } from '../src/game';
import type { Controls } from '../src/game';
import { LEVELS } from '../src/levels';
import type { Sounds } from '../src/sound';
import { clamp } from '../src/vec';

const silent = new Proxy({}, { get: () => () => {} }) as Sounds;
const newGame = () => new Game(silent, () => {});
const idle: Controls = { pitch: 0, roll: 0, throttle: 0, brake: false };

/** A simple pilot: aim for the next opening (or the block's top), then the ring. */
function autopilot(game: Game): Controls {
  const level = LEVELS[game.levelIndex!], p = game.plane, [x, y, z] = p.pos;
  const row = level.rows.find((r) => r.z + 45 > z);
  const nextGap = level.rows.find((r) => r.z + 45 > z && 'gap' in r);
  const tx = !row ? level.goal[0] : 'gap' in row ? row.gap : nextGap && 'gap' in nextGap ? nextGap.gap : 0;
  const ty = !row ? level.goal[1] : 'over' in row ? row.over + 40 : 80;
  const tz = !row ? level.goal[2] : row.z - 40;
  const heading = Math.atan2(tx - x, Math.max(tz - z, 120));
  const roll = clamp((heading - p.yaw) * 2.5, -0.9, 0.9);
  const pitch = clamp((ty - y) / 150, -0.35, 0.35);
  return { pitch: clamp((pitch - p.pitch) * 6, -1, 1), roll: clamp((roll - p.roll) * 4, -1, 1), throttle: 0, brake: false };
}

function play(game: Game, pilot: (g: Game) => Controls, seconds = 120): void {
  for (let i = 0; i < seconds * 60 && game.status === null; i++) game.update(1 / 60, pilot(game));
}

describe('city run', () => {
  LEVELS.forEach((level, i) => {
    it(`level ${i + 1} (${level.name}) can be flown to its destination`, () => {
      const game = newGame();
      game.startLevel(i);
      play(game, autopilot);
      expect(game.status?.text, `stopped at ${game.plane.pos.map(Math.round)}`).toMatch(/Reached|complete/);
      expect(game.plane.wingLost).toBeNull();
    });
  });

  it('flying straight on hits the buildings from level 2 up', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const game = newGame();
      game.startLevel(i);
      play(game, () => idle);
      expect(game.status?.text).toBe('CRASHED!');
    }
  });

  it('fails when you leave the zone and retries from the start', () => {
    const game = newGame();
    game.startLevel(0);
    game.plane.pos = [LEVELS[0].halfWidth + 1, 80, 100];
    game.update(1 / 60, idle);
    expect(game.status?.text).toBe('Out of the flight zone!');
    game.restart();
    expect(game.status).toBeNull();
    expect(game.plane.pos).toEqual(LEVELS[0].start);
  });

  it('Enter only advances a finished level, and L returns to free flight', () => {
    const game = newGame();
    game.toggleCityRun();
    game.nextLevel();
    expect(game.levelIndex).toBe(0);
    play(game, autopilot);
    game.nextLevel();
    expect(game.levelIndex).toBe(1);
    game.toggleCityRun();
    expect(game.levelIndex).toBeNull();
    expect(game.levelState).toBeNull();
  });

  it('keeps the chosen aircraft', () => {
    const game = newGame();
    game.selectAircraft(1);
    game.startLevel(0);
    expect(game.plane.spec).toBe(AIRCRAFT[1]);
  });
});
