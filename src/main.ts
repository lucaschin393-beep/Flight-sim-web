/** Browser entry point: canvases, keyboard, sound unlock and the animation loop. */
import * as cfg from './config';
import { Game } from './game';
import type { Controls, Hangar } from './game';
import { Hud } from './hud';
import { MAPS } from './maps';
import { SceneView } from './sceneview';
import { Sounds } from './sound';

const viewCanvas = document.getElementById('view') as HTMLCanvasElement;
const hudCanvas = document.getElementById('hud') as HTMLCanvasElement;
const startScreen = document.getElementById('start') as HTMLDivElement;

const scene = new SceneView(viewCanvas);
const hudCtx = hudCanvas.getContext('2d')!;
const hud = new Hud(hudCtx);
const sounds = new Sounds();
// Which levels are unlocked survives a reload. Storage can be unavailable (private windows).
const PROGRESS_KEY = 'cityRunBeaten';
const TUTORIAL_KEY = 'tutorialSeen';
const HANGAR_KEY = 'cityHangar';
const game = new Game(sounds, (text, seconds) => hud.notify(text, seconds), {
  load: () => {
    try {
      return Number(localStorage.getItem(PROGRESS_KEY));
    } catch {
      return 0;
    }
  },
  save: (beaten) => {
    try {
      localStorage.setItem(PROGRESS_KEY, String(beaten));
    } catch { /* progress just lasts until the page is closed */ }
  },
  tutorialSeen: () => {
    try {
      localStorage.setItem(TUTORIAL_KEY, '1');
    } catch { /* it will be offered again next visit */ }
  },
  loadHangar: () => {
    try {
      return JSON.parse(localStorage.getItem(HANGAR_KEY) ?? 'null') as Hangar | null;
    } catch {
      return null;
    }
  },
  saveHangar: (hangar) => {
    try {
      localStorage.setItem(HANGAR_KEY, JSON.stringify(hangar));
    } catch { /* purchases just last until the page is closed */ }
  },
});

// First visit: start with the tutorial.
let seenTutorial = false;
try {
  seenTutorial = localStorage.getItem(TUTORIAL_KEY) === '1';
} catch { /* treat as a first visit */ }
if (!seenTutorial) game.startTutorial();

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  scene.resize(w, h);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  hudCanvas.width = Math.floor(w * dpr);
  hudCanvas.height = Math.floor(h * dpr);
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  hud.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

// -- keyboard -------------------------------------------------------------
const down = new Set<string>();
let started = false;

function start(): void {
  sounds.unlock(); // browsers only allow audio after a user gesture
  if (!started) {
    started = true;
    startScreen.style.display = 'none';
  }
}
startScreen.addEventListener('pointerdown', start);
window.addEventListener('pointerdown', () => sounds.unlock());

// -- hitbox button ----------------------------------------------------------
const hitboxButton = document.getElementById('hitboxes') as HTMLButtonElement;
function toggleHitboxes(): void {
  game.toggleHitboxes();
  hitboxButton.classList.toggle('on', game.showHitboxes);
  hitboxButton.textContent = game.showHitboxes ? 'Hide hitboxes (K)' : 'Show hitboxes (K)';
}
hitboxButton.addEventListener('click', () => {
  toggleHitboxes();
  hitboxButton.blur(); // so Space keeps pausing instead of pressing the button again
});

const BLOCKED = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1', 'F2', 'F3', 'F4', 'F5']);

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey) return; // leave browser shortcuts alone
  if (BLOCKED.has(e.code)) e.preventDefault();
  if (!started) {
    if (e.code !== 'Escape') start();
    return;
  }
  sounds.unlock();
  down.add(e.code);
  if (e.repeat) return;
  const fkey = /^F([1-5])$/.exec(e.code);
  if (fkey) game.switchMap(Number(fkey[1]) - 1);
  else if (e.code === 'Space' || e.code === 'Escape') game.togglePause();
  else if (e.code === 'KeyP') game.cycleView();
  else if (e.code === 'KeyH') hud.showHelp = !hud.showHelp;
  else if (e.code === 'KeyR') game.restart();
  else if (e.code === 'KeyN') {
    if (game.levelIndex === null) game.switchMap(game.mapIndex + 1);
    else game.cycleLevel();
  } else if (e.code === 'KeyL') game.toggleCityRun();
  else if (e.code === 'Enter') game.nextLevel();
  else if (e.code === 'KeyT') game.toggleTutorial();
  else if (e.code === 'KeyV') game.toggleHangar();
  else if (e.code === 'KeyO') game.switchWorld();
  else if (e.code === 'KeyK') toggleHitboxes();
  else if (e.code === 'KeyM') hud.notify(sounds.toggleMute() ? 'Sound off' : 'Sound on');
  else if (e.code === 'KeyG') game.toggleGear();
  else if (e.code === 'KeyC') game.selectAircraft('next');
  else if (/^Digit[1-9]$/.test(e.code)) game.selectAircraft(Number(e.code.slice(5)) - 1);
});
window.addEventListener('keyup', (e) => down.delete(e.code));
window.addEventListener('blur', () => down.clear());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !game.paused) game.togglePause();
});

const held = (...codes: string[]): number => (codes.some((c) => down.has(c)) ? 1 : 0);

function controls(): Controls {
  const pitchSign = cfg.INVERT_PITCH ? -1 : 1;
  return {
    pitch: (held('KeyS') - held('KeyW')) * pitchSign,
    roll: held('KeyD') - held('KeyA'),
    throttle: held('ShiftLeft', 'ShiftRight', 'KeyE', 'ArrowUp') - held('ControlLeft', 'ControlRight', 'KeyQ', 'ArrowDown'),
    brake: down.has('KeyB'),
    fire: down.has('KeyF'),
    missile: down.has('KeyX'),
  };
}

// -- loop -----------------------------------------------------------------
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (started) game.update(dt, controls());

  scene.render({
    world: game.world,
    plane: game.plane,
    camera: game.camera,
    shake: game.shake(),
    drawPlane: !game.firstPerson,
    missilesLoaded: game.missilesLoaded,
    wrecked: game.explosion !== null,
    explosion: game.explosion,
    wingPieces: game.wingPieces,
    takenCoins: game.takenCoins,
    traffic: game.traffic,
    hitboxes: game.hitboxInput,
    combat: game.combat,
    time: now / 1000,
  });
  hud.draw({
    plane: game.plane,
    viewName: game.view,
    mapName: game.world.map.name,
    status: game.status,
    paused: game.paused && started,
    firstPerson: game.firstPerson,
    crosshair: game.aimPoint ? scene.toScreen(game.aimPoint) : null,
    lock: game.missileLock ? scene.toScreen(game.missileLock.pos) : null,
    flash: game.explosion ? game.explosion.flash : 0,
    level: game.levelState,
    tutorial: game.tutorialState,
    hangar: game.hangarState,
    hitboxes: game.showHitboxes,
  });
  requestAnimationFrame(frame);
}
game.camera.follow(game.plane, game.view, 0);
requestAnimationFrame(frame);

// Handy for poking around in the browser console.
(window as unknown as Record<string, unknown>).game = game;
(window as unknown as Record<string, unknown>).maps = MAPS;
(window as unknown as Record<string, unknown>).view3d = scene;
