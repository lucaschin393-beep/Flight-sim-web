/** three.js extras for buildings and City Run: window textures, the runway beacons, zone walls. */
import * as THREE from 'three';
import { COIN_RADIUS } from './fleet';
import { polysToGeometry, setFrame } from './geometry';
import { BLAST_TIME, BURST_TIME, FLASH_TIME, SMOKE_TIME } from './combat';
import type { Battery, Blast, Bullet, Combat, Flash, Missile, Puff } from './combat';
import { batteryPolys, missilePolys } from './meshes';
import { eulerBasis } from './vec';
import { modelFor, trafficBasis } from './traffic';
import type { Traffic, TrafficKind } from './traffic';
import { CityWorld, STRIP_HALF_WIDTH, STRIP_LENGTH } from './levels';
import { Rng } from './rng';
import type { Vec3 } from './vec';
import { BUILDING_COLORS } from './world';
import type { Facade, World } from './world';

const BAY = 4.0; // metres per window across
const FLOOR = 3.5; // metres per storey
const TILES = 16; // windows across and storeys up in one texture

/** One texture per building colour: two glass curtain walls and two masonry styles. */
function facadeTexture(style: number, night: boolean): THREE.Texture {
  const cell = 32;
  const c = document.createElement('canvas');
  c.width = c.height = cell * TILES;
  const g = c.getContext('2d')!;
  const rng = new Rng(style + 1);
  // after dark the walls are near black and many more windows glow, each tower in its own colour
  const [r, gr, b] = BUILDING_COLORS[style].map((v) => (night ? Math.round(v * 0.16) : v));
  const glow = ['rgb(255,220,130)', 'rgb(90,230,255)', 'rgb(255,100,210)', 'rgb(150,255,160)'][style];
  g.fillStyle = `rgb(${r},${gr},${b})`;
  g.fillRect(0, 0, c.width, c.height);
  const glass = style === 0 || style === 2;
  for (let row = 0; row < TILES; row++) {
    for (let col = 0; col < TILES; col++) {
      const x = col * cell, y = row * cell;
      const [wx, wy, ww, wh] = glass ? [2, 5, cell - 4, cell - 8] : [8, 7, cell - 16, cell - 13];
      const lit = rng.random() < (night ? 0.4 : 0.13);
      const shade = rng.uniform(-18, 18);
      const pane = g.createLinearGradient(x, y + wy, x, y + wy + wh);
      const dim = night ? 0.25 : 1;
      const glass2 = (v: number) => Math.round((v + shade) * dim);
      pane.addColorStop(0, lit ? (night ? glow : 'rgb(255,226,150)') : `rgb(${glass2(92)},${glass2(132)},${glass2(170)})`);
      pane.addColorStop(1, lit ? (night ? glow : 'rgb(236,184,96)') : `rgb(${glass2(36)},${glass2(54)},${glass2(78)})`);
      g.fillStyle = pane;
      g.fillRect(x + wx, y + wy, ww, wh);
      if (!glass) { // sill and centre mullion
        g.fillStyle = night ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.55)';
        g.fillRect(x + wx - 2, y + wy + wh, ww + 4, 3);
        g.fillRect(x + wx + ww / 2 - 1, y + wy, 2, wh);
      }
    }
    g.fillStyle = 'rgba(0,0,0,0.22)'; // floor line
    g.fillRect(0, row * cell, c.width, 2);
  }
  const texture = new THREE.CanvasTexture(c);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** By day the walls take the sunlight; at night they keep their own glow. */
export function facadeMaterials(theme = 0): THREE.Material[] {
  return BUILDING_COLORS.map((_, i) => {
    const night = theme === 1;
    const options = { map: facadeTexture(i, night), vertexColors: true };
    if (night) return new THREE.MeshBasicMaterial(options);
    // dusk: the same walls in the red light of the sun going down
    return new THREE.MeshLambertMaterial({ ...options, color: theme === 2 ? 0xffa88c : 0xffffff });
  });
}

/** The four walls of each building, merged per texture style. */
export function facadeGeometries(list: readonly Facade[]): [number, THREE.BufferGeometry][] {
  const byStyle = new Map<number, { pos: number[]; nor: number[]; uv: number[]; col: number[] }>();
  for (const f of list) {
    let d = byStyle.get(f.style);
    if (!d) byStyle.set(f.style, d = { pos: [], nor: [], uv: [], col: [] });
    const x0 = f.x - f.sx / 2, x1 = f.x + f.sx / 2;
    const z0 = -(f.z - f.sz / 2), z1 = -(f.z + f.sz / 2); // three.js looks down -z
    // Each wall: the bottom corners (left to right as seen from outside) and the outward normal.
    const walls: [number, number, number, number, number, number][] = [
      [x0, z0, x1, z0, 0, 1], [x1, z1, x0, z1, 0, -1], [x1, z0, x1, z1, 1, 0], [x0, z1, x0, z0, -1, 0],
    ];
    for (const [ax, az, bx, bz, nx, nz] of walls) {
      const u = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / BAY)) / TILES;
      const v = Math.max(1, Math.round(f.h / FLOOR)) / TILES;
      const corner = [[ax, 0, az, 0, 0], [bx, 0, bz, u, 0], [bx, f.h, bz, u, v], [ax, f.h, az, 0, v]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [x, y, z, cu, cv] = corner[i];
        d.pos.push(x, y, z);
        d.nor.push(nx, 0, nz);
        d.uv.push(cu, cv);
        const shade = y === 0 ? 0.7 : 1; // darker toward the street
        d.col.push(shade, shade, shade);
      }
    }
  }
  return [...byStyle].map(([style, d]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(d.col, 3));
    geo.computeBoundingSphere();
    return [style, geo];
  });
}

/** The runway beacons, the see-through walls of the flight zone and the gold coins. */
/** Longest a tracer streak is drawn, in metres: yours fly much faster than the enemy's. */
const TRACER_LENGTH = { mine: 24, enemy: 11 };
const TRACER_COLORS = { mine: { core: 0xffffe8, glow: 0xffb030 }, enemy: { core: 0xffe0c8, glow: 0xff4818 } };

const MISSILE_LENGTH = 3.2; // metres, as drawn in flight

/** A soft round puff, white in the middle and clear at the edge: tinted for smoke. */
function puffTexture(): THREE.Texture {
  const size = 64, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** A soft white-hot spot fading out to nothing: the muzzle flash and the glow of a blast. */
function glowTexture(): THREE.Texture {
  const size = 64, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,240,1)');
  grad.addColorStop(0.25, 'rgba(255,220,140,0.9)');
  grad.addColorStop(0.6, 'rgba(255,130,40,0.35)');
  grad.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * One tracer round: a thin white-hot core inside a wider coloured glow, both stretched back from
 * the round's tip along the way it flies (the geometry runs from z = 0 back to z = -1).
 */
function tracerMesh(): THREE.Group {
  const streak = (width: number, opacity: number) => {
    const geo = new THREE.CylinderGeometry(width, width * 0.35, 1, 6, 1, true);
    geo.rotateX(Math.PI / 2); // along z, the wide end at the tip
    geo.translate(0, 0, -0.5);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity, fog: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
  };
  const group = new THREE.Group();
  group.add(streak(0.16, 1), streak(0.42, 0.85));
  return group;
}

export class LevelMarkers {
  private readonly root = new THREE.Group();
  private beams: THREE.Mesh[] = [];
  private coins: THREE.Mesh[] = [];
  private traffic = new Map<number, THREE.Mesh>();
  private tracers: THREE.Group[] = [];
  private blasts: THREE.Mesh[] = [];
  private flashes: THREE.Sprite[] = [];
  private glow: THREE.Texture | null = null;
  private puff: THREE.Texture | null = null;
  private missiles: THREE.Group[] = [];
  private smoke: THREE.Sprite[] = [];
  private batteries = new Map<number, { base: THREE.Mesh; turret: THREE.Mesh }>();
  private bursts: { smoke: THREE.Sprite; flash: THREE.Sprite }[] = [];

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  set(world: World): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Sprite) o.material.dispose();
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat()) m.dispose();
    });
    this.root.clear();
    this.beams = [];
    this.coins = [];
    this.traffic.clear();
    this.tracers = [];
    this.blasts = [];
    this.flashes = [];
    this.missiles = [];
    this.smoke = [];
    this.batteries.clear();
    this.bursts = [];
    if (!(world instanceof CityWorld)) return;
    const { runway, halfWidth, ceiling } = world.level;
    const wall = [0xff7a3c, 0x37d8ff, 0xff4aa0][world.theme];
    const add = (geo: THREE.BufferGeometry, color: number, opacity: number) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color, opacity, transparent: opacity < 1, depthWrite: opacity === 1, side: THREE.DoubleSide, fog: false }));
      this.root.add(mesh);
      return mesh;
    };
    // A beacon at each corner of the threshold, clear of the runway itself.
    this.beams = [-1, 1].map((side) => {
      const beam = add(new THREE.CylinderGeometry(3, 3, 600, 12, 1, true), 0x4dffa0, 0.35);
      beam.position.set(runway.x + side * (STRIP_HALF_WIDTH + 10), 300, -runway.z);
      return beam;
    });
    this.coins = world.coins.map(([x, y, z]) => {
      const disc = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, 1.2, 24).rotateX(Math.PI / 2);
      // Materials for the rim and the two faces.
      const gold = [0xc88a10, 0xffd23c, 0xffd23c].map((color) => new THREE.MeshBasicMaterial({ color }));
      const coin = new THREE.Mesh(disc, gold);
      coin.position.set(x, y, -z);
      this.root.add(coin);
      return coin;
    });
    // Walls: a faint pane with bright rails every 55 m up to the ceiling.
    const length = runway.z + STRIP_LENGTH + 400;
    for (const x of [-halfWidth, halfWidth]) {
      const pane = add(new THREE.PlaneGeometry(length, ceiling), wall, 0.1);
      pane.rotation.y = Math.PI / 2;
      pane.position.set(x, ceiling / 2, -(length / 2 - 200));
      for (let y = 55; y <= ceiling; y += 55) {
        add(new THREE.BoxGeometry(0.8, 0.8, length), wall, 0.5).position.set(x, Math.min(y, ceiling), pane.position.z);
      }
    }
  }

  private trafficMesh(kind: TrafficKind): THREE.Mesh {
    // The plane, plus lights that show from far off at night (unlit, so they never dim): an
    // airliner's are red, green and white; an enemy's are all red.
    const enemy = kind !== 'airliner';
    const geo = polysToGeometry(modelFor(kind).body);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x333333 }));
    const [tip, nose, size] = ({ airliner: [13.8, 13.8, 0.8], fighter: [5.4, 7.2, 0.8], gunship: [13.3, 9.6, 1.0],
      interceptor: [6.0, 9.9, 0.8], drone: [3.0, 2.4, 0.35] } as const)[kind];
    for (const [x, color] of [[-tip, 0xff3030], [tip, enemy ? 0xff3030 : 0x30ff60], [0, enemy ? 0xff3030 : 0xffffff]]) {
      const light = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color, fog: false }));
      light.position.set(x, x ? 0 : 0.5, x ? 1 : -nose); // local z is mirrored
      mesh.add(light);
    }
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  private moveTraffic(traffic: readonly Traffic[]): void {
    for (const mesh of this.traffic.values()) mesh.visible = false;
    for (const t of traffic) {
      let mesh = this.traffic.get(t.id);
      if (!mesh) this.traffic.set(t.id, mesh = this.trafficMesh(t.kind));
      const [fwd, right, up] = trafficBasis(t);
      setFrame(mesh, t.pos, right, up, fwd);
      mesh.visible = true;
    }
  }

  private moveShots(bullets: readonly Bullet[], blasts: readonly Blast[], flashes: readonly Flash[]): void {
    while (this.tracers.length < bullets.length) {
      const tracer = tracerMesh();
      this.root.add(tracer);
      this.tracers.push(tracer);
    }
    const ahead = new THREE.Vector3();
    this.tracers.forEach((tracer, i) => {
      const b = bullets[i];
      tracer.visible = b !== undefined;
      if (!b) return;
      const kind = b.mine ? 'mine' : 'enemy';
      const speed = Math.hypot(...b.velocity);
      tracer.position.set(b.pos[0], b.pos[1], -b.pos[2]);
      tracer.lookAt(ahead.set(b.pos[0] + b.velocity[0], b.pos[1] + b.velocity[1], -(b.pos[2] + b.velocity[2])));
      // Never longer than the path flown so far, so a streak doesn't reach back behind the gun.
      const length = Math.max(0.5, Math.min(TRACER_LENGTH[kind], b.age * speed));
      const girth = b.mine ? 2.4 : 3.2;
      tracer.scale.set(girth, girth, length);
      const [core, glow] = tracer.children as THREE.Mesh[];
      (core.material as THREE.MeshBasicMaterial).color.set(TRACER_COLORS[kind].core);
      (glow.material as THREE.MeshBasicMaterial).color.set(TRACER_COLORS[kind].glow);
    });

    this.glow ??= glowTexture();
    while (this.flashes.length < flashes.length) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glow, transparent: true, fog: false, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      this.root.add(sprite);
      this.flashes.push(sprite);
    }
    this.flashes.forEach((sprite, i) => {
      const f = flashes[i];
      sprite.visible = f !== undefined;
      if (!f) return;
      sprite.position.set(f.pos[0], f.pos[1], -f.pos[2]);
      const fade = 1 - f.age / FLASH_TIME;
      // A different size every shot, so a burst flickers.
      sprite.scale.setScalar((f.mine ? 4.5 : 3.5) * (0.7 + 0.6 * Math.random()));
      sprite.material.opacity = fade;
      sprite.material.color.set(f.mine ? 0xffe0a0 : 0xff9060);
    });

    while (this.blasts.length < blasts.length) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({
        color: 0xffa030, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      this.root.add(mesh);
      this.blasts.push(mesh);
    }
    this.blasts.forEach((mesh, i) => {
      const b = blasts[i];
      mesh.visible = b !== undefined;
      if (!b) return;
      mesh.position.set(b.pos[0], b.pos[1], -b.pos[2]);
      mesh.scale.setScalar(3 + 30 * b.age);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 1 - b.age / BLAST_TIME;
    });
  }

  /** Missiles in flight, each with its motor's flame, and the smoke they leave behind. */
  private moveMissiles(missiles: readonly Missile[], smoke: readonly Puff[]): void {
    this.glow ??= glowTexture();
    this.puff ??= puffTexture();
    while (this.missiles.length < missiles.length) {
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      group.add(new THREE.Mesh(polysToGeometry(missilePolys(MISSILE_LENGTH)), new THREE.MeshLambertMaterial({ vertexColors: true })));
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070,
      }));
      flame.position.set(0, 0, MISSILE_LENGTH * 0.62); // just behind the tail (three.js z is backward)
      group.add(flame);
      this.root.add(group);
      this.missiles.push(group);
    }
    this.missiles.forEach((group, i) => {
      const m = missiles[i];
      group.visible = m !== undefined;
      if (!m) return;
      const speed = Math.hypot(...m.velocity);
      const f = speed > 0 ? m.velocity.map((v) => v / speed) : [0, 0, 1];
      // right = up x forward, up = forward x right (x right, y up, z forward)
      let r = [f[2], 0, -f[0]], rl = Math.hypot(...r);
      if (rl < 1e-6) [r, rl] = [[1, 0, 0], 1];
      r = r.map((v) => v / rl);
      const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
      setFrame(group, m.pos, r as unknown as Vec3, u as unknown as Vec3, f as unknown as Vec3);
      const flame = group.children[1] as THREE.Sprite;
      flame.visible = m.age > 0.25; // the motor lights once it has dropped clear
      flame.scale.setScalar(2.2 + Math.random() * 1.2);
    });
    while (this.smoke.length < smoke.length) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puff, transparent: true, depthWrite: false }));
      this.root.add(sprite);
      this.smoke.push(sprite);
    }
    this.smoke.forEach((sprite, i) => {
      const p = smoke[i];
      sprite.visible = p !== undefined;
      if (!p) return;
      const t = p.age / SMOKE_TIME;
      sprite.position.set(p.pos[0], p.pos[1], -p.pos[2]);
      sprite.scale.setScalar(1.2 + 7 * t); // spreads out as it hangs in the air
      sprite.material.opacity = 0.75 * (1 - t);
      sprite.material.color.setScalar(0.95 - 0.25 * t); // white near the missile, greyer as it thins
    });
  }

  /** The anti-aircraft guns, turned toward you; knocked-out ones are left as blackened wrecks. */
  private moveBatteries(batteries: readonly Battery[], downed: ReadonlySet<number>): void {
    for (const b of batteries) {
      let view = this.batteries.get(b.id);
      if (!view) {
        const polys = batteryPolys();
        const material = () => new THREE.MeshLambertMaterial({ vertexColors: true });
        view = { base: new THREE.Mesh(polysToGeometry(polys.base), material()), turret: new THREE.Mesh(polysToGeometry(polys.turret), material()) };
        this.root.add(view.base, view.turret);
        this.batteries.set(b.id, view);
      }
      const [fwd0, right0, up0] = eulerBasis(0, 0, 0);
      setFrame(view.base, b.pos, right0, up0, fwd0);
      const [ax, ay, az] = b.aim;
      const [fwd, right, up] = eulerBasis(Math.atan2(ax, az), Math.max(0.05, Math.atan2(ay, Math.hypot(ax, az))), 0);
      setFrame(view.turret, b.pos, right, up, fwd);
      const out = downed.has(b.id);
      view.turret.visible = !out;
      (view.base.material as THREE.MeshLambertMaterial).color.setScalar(out ? 0.25 : 1);
    }
  }

  /** Flak bursts: a bright flash, then a black puff of smoke that spreads and thins. */
  private moveBursts(bursts: readonly Blast[]): void {
    this.glow ??= glowTexture();
    this.puff ??= puffTexture();
    while (this.bursts.length < bursts.length) {
      const smoke = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puff, transparent: true, depthWrite: false, color: 0x55504c }));
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb060,
      }));
      this.root.add(smoke, flash);
      this.bursts.push({ smoke, flash });
    }
    this.bursts.forEach(({ smoke, flash }, i) => {
      const b = bursts[i];
      smoke.visible = flash.visible = b !== undefined;
      if (!b) return;
      const t = b.age / BURST_TIME;
      smoke.position.set(b.pos[0], b.pos[1], -b.pos[2]);
      smoke.scale.setScalar(7 + 18 * Math.sqrt(t));
      smoke.material.opacity = 0.9 * (1 - t);
      flash.position.copy(smoke.position);
      flash.visible = b.age < 0.15;
      flash.scale.setScalar(12 * (1 - b.age / 0.15) + 4);
    });
  }

  animate(time: number, taken: ReadonlySet<number>, traffic: readonly Traffic[], combat?: Combat): void {
    this.moveTraffic(traffic);
    // Flak shells in flight look like the enemy's tracers.
    const shells: Bullet[] = (combat?.shells ?? []).map((s) => ({ pos: s.pos, velocity: s.velocity, mine: false, age: s.age }));
    this.moveShots([...(combat?.bullets ?? []), ...shells], combat?.blasts ?? [], combat?.flashes ?? []);
    this.moveBatteries(combat?.batteries ?? [], combat?.downed ?? new Set());
    this.moveBursts(combat?.bursts ?? []);
    this.moveMissiles([...(combat?.missiles ?? []), ...(combat?.enemyMissiles ?? [])], combat?.smoke ?? []);
    this.coins.forEach((coin, i) => {
      coin.visible = !taken.has(i);
      coin.rotation.y = time * 3 + i;
    });
    for (const beam of this.beams) beam.scale.x = beam.scale.z = 1 + 0.3 * Math.sin(time * 4);
  }
}
