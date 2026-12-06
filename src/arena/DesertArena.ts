// The v2 arena: a ruined desert base at dusk. Builds the terrain, painted sky,
// sun + height fog, ruins (visual + Rapier colliders) and ground detail.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { World as PhysWorld } from '@dimforge/rapier3d-compat';
import {
  abs, bumpMap, cameraPosition, clamp, dot, exp, float, fog, fract, length, max, min, mix, normalize, positionLocal,
  positionWorld, pow, sign, sin, smoothstep, step, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONST } from '../game/constants';
import { getNoiseTexture } from '../render/textures';
import type { Tier } from '../render/quality';
import { GroundDetail, type Blocker } from './GroundDetail';
import { Wreckage, type Destructible } from './Wreckage';
import { APRON_RADIUS, PLAY_HALF, PLAY_SIZE, GRID, gridHeight, mulberry32, terrainHeight } from './terrain';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export const ARENA_GRAVITY = -18;

export interface ArenaStats {
  grass: number;
  scrub: number;
  rocks: number;
  sand: number;
  chunks: number;
  colliders: number;
  shadows: boolean;
  /** Destructible cover pieces, how many are gone, and whether they really break. */
  destructibles: number;
  destroyed: number;
  debris: number;
  destruction: boolean;
}

export interface ArenaInfo {
  spawnPoints: THREE.Vector3[];
  playerSpawn: THREE.Vector3;
  /** Half-extent enemies wander within (wave/Training mode). */
  roam: number;
  groundHeight(x: number, z: number): number;
  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3): void;
  applyQuality(tier: Tier): void;
  /** Blast wave through the ground detail. */
  blast(pos: THREE.Vector3, strength: number): void;
  /** Damage destructible cover near a point / behind a physics collider. */
  damageRuins(pos: THREE.Vector3, radius: number, dmg: number): void;
  damageRuinCollider(handle: number, dmg: number, from: THREE.Vector3): void;
  /** Called when a piece of cover is destroyed (`broke` = it really shattered). */
  onRuinDestroyed: ((center: THREE.Vector3, size: number, broke: boolean) => void) | null;
  readonly sunDir: THREE.Vector3;
  readonly wind: THREE.Vector3;
  stats(): ArenaStats;
  dispose(): void;
}

// Direction *to* the sun: low over the far side of the arena from the player
// spawn, so the opening view looks into the sunset.
const SUN_DIR = new THREE.Vector3(-0.42, 0.19, -0.89).normalize();
const WIND = new THREE.Vector3(0.85, 0, 0.53).normalize();
const SHADOW_HALF = 75;

const TERRAIN_SIZE = 1600;
const TERRAIN_SEGS = TERRAIN_SIZE / GRID; // aligned with the physics heightfield
const FIELD_CELLS = PLAY_SIZE / GRID;

const sunDirNode = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
const sunFlatNode = (() => {
  const f = new THREE.Vector3(SUN_DIR.x, 0, SUN_DIR.z).normalize();
  return vec3(f.x, 0, f.z);
})();

/** Horizon haze colour for a view direction: hot toward the sun, mauve away. */
function hazeColor(dir: N): N {
  const flat = normalize(vec3(dir.x, 0, dir.z).add(vec3(0, 0, 1e-4)));
  const s = pow(max(dot(flat, sunFlatNode), 0), 3);
  return mix(vec3(0.4, 0.3, 0.38), vec3(1.1, 0.56, 0.3), s);
}

function buildSky(): THREE.Mesh {
  const noise = getNoiseTexture();
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  const dir = normalize(positionLocal);
  const el = dir.y;
  const sunAmt = max(dot(dir, sunDirNode), 0);

  const horizon = hazeColor(dir);
  const mid = mix(vec3(0.36, 0.22, 0.42), vec3(0.95, 0.4, 0.3), pow(sunAmt, 2));
  const zenith = vec3(0.055, 0.085, 0.22);
  let col: N = mix(horizon, mid, smoothstep(0, 0.2, el));
  col = mix(col, zenith, smoothstep(0.1, 0.72, el));

  // sun: wide glow, tight corona, HDR disc (blooms)
  col = col
    .add(vec3(1, 0.45, 0.18).mul(pow(sunAmt, 14)).mul(0.5))
    .add(vec3(1, 0.7, 0.4).mul(pow(sunAmt, 220)).mul(1.3))
    .add(vec3(1, 0.8, 0.5).mul(smoothstep(0.99955, 0.9998, sunAmt)).mul(14));

  // painted cloud streaks on a virtual sky plane, lit from below by the sun
  const plane = dir.xz.div(max(el, 0).add(0.1));
  const cuv = plane.mul(vec2(0.03, 0.1)).add(vec2(0.31, 0.17));
  const n = texture(noise, cuv).a.mul(0.65).add(texture(noise, cuv.mul(2.7).add(0.4)).a.mul(0.35));
  const cover = smoothstep(0.5, 0.7, n).mul(smoothstep(0.015, 0.13, el)).mul(smoothstep(0.95, 0.45, el));
  const rim = cover.mul(float(1).sub(cover)).mul(4);
  const lit = clamp(pow(sunAmt, 1.5).mul(0.95).add(rim.mul(0.22)), 0, 1);
  const cloud = mix(vec3(0.19, 0.13, 0.23), vec3(1.55, 0.62, 0.3), lit).add(
    vec3(0.9, 0.42, 0.22).mul(rim).mul(sunAmt.add(0.25)),
  );
  col = mix(col, cloud, cover.mul(0.88));

  mat.colorNode = col;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Distance haze plus an analytic ground-hugging height fog. */
function buildFog(): N {
  const ray = positionWorld.sub(cameraPosition);
  const dist = length(ray);
  const dir = ray.div(dist);
  const density = 0.0042;
  const falloff = 0.05;
  const dy = mix(float(1), sign(dir.y), step(1e-3, abs(dir.y))).mul(max(abs(dir.y), 1e-3));
  const heightFog = float(density / falloff)
    .mul(exp(cameraPosition.y.mul(-falloff)))
    .mul(float(1).sub(exp(dist.mul(dy).mul(-falloff))))
    .div(dy);
  const depth = max(heightFog, 0).add(dist.mul(0.00075));
  const factor = min(float(1).sub(exp(depth.negate())), 0.97);
  return fog(hazeColor(dir), factor);
}

function buildTerrain(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGS, TERRAIN_SEGS);
  geo.rotateX(-Math.PI / 2);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();

  const noise = getNoiseTexture();
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0 });
  const w = positionWorld.xz;
  const blotch = texture(noise, w.mul(0.0035)).r;
  const mid = texture(noise, w.mul(0.027)).r;
  const grain = texture(noise, w.mul(0.33)).g;
  let sand: N = mix(vec3(0.41, 0.28, 0.18), vec3(0.78, 0.61, 0.41), blotch.mul(0.55).add(mid.mul(0.45)));
  sand = sand.mul(grain.mul(0.3).add(0.85));

  // cracked concrete apron in the middle, half buried at its edge
  const r = length(w);
  const edgeNoise = texture(noise, w.mul(0.02)).r.sub(0.5).mul(16);
  const apron = smoothstep(APRON_RADIUS, APRON_RADIUS - 7, r.add(edgeNoise));
  const cell = fract(w.div(13));
  const seam = max(smoothstep(0.035, 0.012, cell.x), smoothstep(0.035, 0.012, cell.y));
  const crack = smoothstep(0.5, 0.47, abs(texture(noise, w.mul(0.045)).a.sub(0.5)).add(0.47));
  let concrete: N = mix(vec3(0.3, 0.28, 0.27), vec3(0.4, 0.37, 0.34), mid).mul(grain.mul(0.25).add(0.85));
  concrete = concrete.mul(float(1).sub(max(seam, crack).mul(0.55)));
  // drifts of sand blown over the slab
  const drift = smoothstep(0.52, 0.7, texture(noise, w.mul(0.012).add(0.2)).r);
  const slab = apron.mul(float(1).sub(drift.mul(0.85)));
  mat.colorNode = mix(sand, concrete, slab);

  const ripple = texture(noise, w.mul(0.085)).b.mul(0.22).add(grain.mul(0.05));
  mat.normalNode = bumpMap(ripple.mul(float(1).sub(slab.mul(0.8))), float(1));

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildHeightfield(phys: PhysWorld): void {
  const n = FIELD_CELLS;
  const heights = new Float32Array((n + 1) * (n + 1));
  // Rapier stores the matrix column-major: rows run along z, columns along x
  for (let col = 0; col <= n; col++) {
    for (let row = 0; row <= n; row++) {
      const x = -PLAY_HALF + (col / n) * PLAY_SIZE;
      const z = -PLAY_HALF + (row / n) * PLAY_SIZE;
      heights[col * (n + 1) + row] = terrainHeight(x, z);
    }
  }
  phys.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: PLAY_SIZE, y: 1, z: PLAY_SIZE }));
}

type MatKey = 'concrete' | 'metal' | 'rust' | 'dark' | 'teal' | 'rock' | 'glow' | 'beacon';

/** Collects ruin pieces, merging geometry per material and emitting colliders. */
class RuinBuilder {
  colliders = 0;
  readonly blockers: Blocker[] = [];
  readonly destructibles: Destructible[] = [];
  /** When > 0, boxes added from now on are destructible cover with this much HP. */
  hp = 0;
  private vcount: Record<string, number> = {};
  private lastStart = 0;
  private lastCount = 0;
  private geos: Record<MatKey, THREE.BufferGeometry[]> = {
    concrete: [], metal: [], rust: [], dark: [], teal: [], rock: [], glow: [], beacon: [],
  };
  private parent = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private world = new THREE.Matrix4();
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scl = new THREE.Vector3();
  private euler = new THREE.Euler();

  constructor(private phys: PhysWorld, readonly rng: () => number) {}

  /** Start a structure at world (x, z) sitting on the terrain. */
  at(x: number, z: number, yaw = 0, blockRadius = 0): void {
    this.parent.compose(
      new THREE.Vector3(x, gridHeight(x, z), z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(1, 1, 1),
    );
    if (blockRadius > 0) this.blockers.push({ x, z, r: blockRadius });
  }

  private place(geo: THREE.BufferGeometry, mat: MatKey, x: number, y: number, z: number, rx: number, ry: number, rz: number): void {
    this.euler.set(rx, ry, rz);
    this.local.compose(this.pos.set(x, y, z), this.quat.setFromEuler(this.euler), this.scl.set(1, 1, 1));
    this.world.multiplyMatrices(this.parent, this.local);
    geo.applyMatrix4(this.world);
    const shade = 0.8 + this.rng() * 0.34;
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3).fill(shade);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.lastStart = this.vcount[mat] ?? 0;
    this.lastCount = count;
    this.vcount[mat] = this.lastStart + count;
    this.geos[mat].push(geo);
    this.world.decompose(this.pos, this.quat, this.scl);
  }

  box(mat: MatKey, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, collide = true): void {
    this.place(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
    if (!collide) return;
    const collider = this.phys.createCollider(
      RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
        .setTranslation(this.pos.x, this.pos.y, this.pos.z)
        .setRotation({ x: this.quat.x, y: this.quat.y, z: this.quat.z, w: this.quat.w }),
    );
    this.colliders++;
    if (this.hp > 0) {
      const half = new THREE.Vector3(w / 2, h / 2, d / 2);
      this.destructibles.push({
        mat, start: this.lastStart, count: this.lastCount, collider,
        center: this.pos.clone(), half, quat: this.quat.clone(), hp: this.hp, alive: true, radius: half.length(),
      });
    }
  }

  cyl(mat: MatKey, r: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, collide = true): void {
    this.place(new THREE.CylinderGeometry(r, r, h, 20), mat, x, y, z, rx, ry, rz);
    if (!collide) return;
    this.phys.createCollider(
      RAPIER.ColliderDesc.cylinder(h / 2, r)
        .setTranslation(this.pos.x, this.pos.y, this.pos.z)
        .setRotation({ x: this.quat.x, y: this.quat.y, z: this.quat.z, w: this.quat.w }),
    );
    this.colliders++;
  }

  boulder(r: number, x: number, y: number, z: number): void {
    const geo = new THREE.IcosahedronGeometry(r, 1);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const seed = this.rng() * 50;
    for (let i = 0; i < p.count; i++) {
      const k = 0.78 + 0.4 * Math.abs(Math.sin(p.getX(i) * 1.7 + seed) * Math.cos(p.getZ(i) * 1.3 + p.getY(i) * 2.1 + seed));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.72, p.getZ(i) * k);
    }
    geo.computeVertexNormals();
    this.place(geo, 'rock', x, y, z, 0, this.rng() * 6, 0);
    this.phys.createCollider(RAPIER.ColliderDesc.ball(r * 0.78).setTranslation(this.pos.x, this.pos.y, this.pos.z));
    this.colliders++;
  }

  rubble(mat: MatKey, count: number, spread: number, x = 0, z = 0): void {
    const r = this.rng;
    for (let i = 0; i < count; i++) {
      const s = 0.8 + r() * 2.2;
      this.box(
        mat, s * (0.8 + r()), s * (0.4 + r() * 0.6), s * (0.7 + r()),
        x + (r() - 0.5) * spread, s * 0.15, z + (r() - 0.5) * spread,
        (r() - 0.5) * 0.9, r() * Math.PI, (r() - 0.5) * 0.9, false,
      );
    }
  }

  finish(group: THREE.Group, env: { time: N }, disposables: { dispose(): void }[]): Map<string, THREE.Mesh> {
    const meshes = new Map<string, THREE.Mesh>();
    const noise = getNoiseTexture();
    const grime = (base: N): N => {
      const streak = texture(noise, vec2(positionWorld.x.add(positionWorld.z).mul(0.11), positionWorld.y.mul(0.035))).r;
      const blot = texture(noise, positionWorld.xz.mul(0.05).add(positionWorld.y.mul(0.07))).g;
      return base.mul(streak.mul(0.6).add(0.55)).mul(blot.mul(0.3).add(0.85));
    };
    const std = (color: N, roughness: number, metalness: number, flat = false): THREE.Material => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness, metalness, vertexColors: true, flatShading: flat });
      m.colorNode = grime(color);
      return m;
    };
    const glow = new THREE.MeshBasicNodeMaterial();
    glow.colorNode = vec3(4.2, 1.9, 0.65);
    const beacon = new THREE.MeshBasicNodeMaterial();
    beacon.colorNode = vec3(7, 0.45, 0.25).mul(smoothstep(0.82, 1, sin(env.time.mul(2.6))).add(0.04));
    const materials: Record<MatKey, THREE.Material> = {
      concrete: std(vec3(0.5, 0.45, 0.4), 0.92, 0),
      metal: std(vec3(0.27, 0.26, 0.27), 0.62, 0.45),
      rust: std(vec3(0.4, 0.21, 0.12), 0.85, 0.2),
      dark: std(vec3(0.09, 0.09, 0.11), 0.7, 0.3),
      teal: std(vec3(0.07, 0.22, 0.27), 0.8, 0.25),
      rock: std(vec3(0.42, 0.32, 0.25), 0.97, 0, true),
      glow,
      beacon,
    };
    for (const key of Object.keys(this.geos) as MatKey[]) {
      const list = this.geos[key];
      disposables.push(materials[key]);
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, materials[key]);
      const lit = key !== 'glow' && key !== 'beacon';
      mesh.castShadow = lit;
      mesh.receiveShadow = lit;
      mesh.name = `ruins-${key}`;
      group.add(mesh);
      meshes.set(key, mesh);
      disposables.push(merged);
    }
    return meshes;
  }
}

function buildRuins(b: RuinBuilder): THREE.Light[] {
  const r = b.rng;
  const lights: THREE.Light[] = [];

  // ---- broken hangar ----
  const HX = -104;
  const HZ = -34;
  const HYAW = 0.45;
  const W = 44;
  const H = 15;
  b.at(HX, HZ, HYAW, 46);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = -30 + i * 10;
      const dmg = side > 0 ? i / 6 : (6 - i) / 9;
      const roll = r();
      const h = H * (1 - dmg * roll * 1.15);
      if (h > 2.5) b.box('concrete', 10.2, h, 1.4, x, h / 2 - 0.8, (side * W) / 2);
      if (h < H - 1) b.rubble('concrete', 3, 9, x, side * (W / 2 + 1));
    }
  }
  const pitch = Math.atan2(7, 20.8);
  for (let i = 0; i < 8; i++) {
    const x = -35 + i * 10;
    const broken = i === 3 || i >= 6;
    for (const s of [-1, 1]) {
      const ph = broken && s > 0 ? H * (0.3 + r() * 0.3) : H + 2;
      b.box('metal', 1.2, ph, 1.2, x, ph / 2 - 0.8, s * (W / 2 - 1.3));
      if (!broken) {
        b.box('metal', 0.9, 0.9, 22.2, x, H + 4.3, s * 10.4, s * pitch, 0, 0, false);
        b.box('glow', 0.35, 0.3, 1.8, x, H - 1.2, s * (W / 2 - 2.1), 0, 0, 0, false);
      }
    }
    if (broken) b.box('metal', 0.9, 0.9, 21, x + 2, 0.7, (r() - 0.5) * 16, 0.1, 0.3 + r() * 1.2, 0.04, false);
  }
  for (const [bay, s] of [[0, -1], [0, 1], [1, -1], [4, -1], [4, 1], [2, 1]] as const) {
    b.box('rust', 9.8, 0.25, 21.6, -30 + bay * 10, H + 4.85, s * 10.4, s * pitch, 0, 0, false);
  }
  b.box('rust', 9.8, 0.25, 18, 2, 0.9, 6, 0.12, 0.5, 0.05, false); // fallen roof sheet
  b.box('concrete', 1.4, H, 13, -35, H / 2 - 0.8, -15.5);
  b.box('concrete', 1.4, H * 0.55, 13, -35, (H * 0.55) / 2 - 0.8, 15.5);
  b.box('concrete', 1.4, 4, 18, -35, H - 2.8, 0, 0, 0, 0, false);
  b.hp = 320;
  b.box('teal', 12, 5.2, 5, -18, 1.8, -12, 0, 0.3, 0);
  b.box('rust', 12, 5.2, 5, -16, 1.8, 9, 0, -0.2, 0.06);
  b.hp = 0;
  const hangarLamp = new THREE.PointLight(0xffa050, 900, 75, 2);
  hangarLamp.position
    .set(-12, 9, 0)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), HYAW)
    .add(new THREE.Vector3(HX, terrainHeight(HX, HZ), HZ));
  lights.push(hangarLamp);

  // ---- control tower ----
  b.at(82, -62, 0.3, 14);
  b.box('concrete', 7, 34, 7, 0, 16, 0);
  b.box('metal', 2.2, 21, 2.2, 4.6, 9.5, 0);
  b.box('concrete', 9.5, 1.2, 9.5, 0, 33.4, 0, 0, 0, 0, false);
  b.box('dark', 12, 4.6, 12, 0, 36.3, 0, 0, 0, 0, false);
  b.box('glow', 12.15, 1.1, 8, 0, 36.8, 1.5, 0, 0, 0, false);
  b.box('concrete', 13.2, 0.7, 13.2, 0, 38.9, 0, 0, 0, 0.03, false);
  b.box('metal', 0.3, 9, 0.3, 3, 43.6, 3, 0, 0, 0.04, false);
  b.box('beacon', 0.7, 0.7, 0.7, 3.2, 48.3, 3, 0, 0, 0, false);
  b.rubble('concrete', 5, 16);
  const towerLamp = new THREE.PointLight(0xff9a48, 500, 60, 2);
  towerLamp.position.set(82, terrainHeight(82, -62) + 34, -62);
  lights.push(towerLamp);

  // ---- snapped tower ----
  b.at(-26, -126, 1.1, 22);
  b.box('concrete', 6.5, 13, 6.5, 0, 5.2, 0, 0.05, 0, 0.09);
  b.box('concrete', 6.2, 21, 6.2, 15, 2.1, 3, 0.1, 0.5, 1.46);
  b.box('metal', 0.5, 7, 0.5, 0.8, 13, 0.6, 0.3, 0, -0.5, false);
  b.rubble('concrete', 9, 20, 5, 1);

  // ---- water tower ----
  b.at(128, 38, 0.2, 12);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('metal', 0.9, 24.5, 0.9, sx * 4.4, 11.4, sz * 4.4, -sz * 0.05, 0, sx * 0.05);
    }
  }
  for (const y of [6.5, 14.5]) {
    for (const s of [-1, 1]) {
      b.box('metal', 9.2, 0.45, 0.45, 0, y, s * 4.2, 0, 0, 0, false);
      b.box('metal', 0.45, 0.45, 9.2, s * 4.2, y, 0, 0, 0, 0, false);
    }
  }
  b.box('metal', 9.4, 0.5, 9.4, 0, 23.6, 0, 0, 0, 0, false);
  b.cyl('rust', 5.6, 7, 0, 27.3, 0, 0, 0, 0, false);
  b.box('beacon', 0.7, 0.7, 0.7, 0, 31.2, 0, 0, 0, 0, false);

  // ---- fuel tanks ----
  b.at(-60, 118, -0.5, 16);
  b.cyl('teal', 4.2, 15, 0, 3.6, 0, Math.PI / 2, 0, 0);
  b.cyl('rust', 4.2, 15, 2, 3.2, 10.5, Math.PI / 2, 0.25, 0.08);
  b.box('concrete', 3, 2, 22, -6, 0.6, 5, 0, 0.1, 0);

  // ---- collapsed perimeter wall ----
  const SEG = 40;
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2 + 0.07;
    if (r() < 0.26) continue;
    const rad = 166 + Math.sin(a * 3 + 1) * 10 + (r() - 0.5) * 6;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    b.at(x, z, -a + Math.PI / 2 + (r() - 0.5) * 0.25, 5);
    const len = 17 + r() * 8;
    const fallen = r() < 0.22;
    if (fallen) {
      b.box('concrete', len, 1.7, 7 + r() * 3, 0, 0.9, 0, 0.18 + r() * 0.2, 0, (r() - 0.5) * 0.12);
    } else {
      const h = 3.5 + r() * 7;
      b.hp = 460;
      b.box('concrete', len, h, 1.7, 0, h / 2 - 1, 0, (r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.07);
      b.hp = 0;
      if (r() < 0.5) b.box('concrete', len * 0.4, 2.5 + r() * 2.5, 1.7, len * 0.25, h + 0.4, 0, 0, 0, 0, false);
      if (r() < 0.55) b.box('metal', 0.5, h + 5, 0.5, -len / 2 + 1, (h + 5) / 2 - 1, 0.4, 0, 0, (r() - 0.5) * 0.3, false);
    }
    if (r() < 0.5) b.rubble('concrete', 3, 12);
  }

  // ---- cover scattered around the apron ----
  const clusters = 18;
  for (let i = 0; i < clusters; i++) {
    const a = (i / clusters) * Math.PI * 2 + r() * 0.25;
    const rad = 66 + r() * 62;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (Math.hypot(x, z - 70) < 16) continue; // keep the player spawn open
    if (Math.hypot(x - HX, z - HZ) < 50) continue;
    const yaw = r() * Math.PI;
    b.at(x, z, yaw, 9);
    const kind = Math.floor(r() * 4);
    if (kind === 0) {
      b.hp = 160;
      for (let k = 0; k < 4; k++) {
        const down = r() < 0.2;
        b.box('concrete', 5.6, 2.6, 1.4, (k - 1.5) * 6.2, down ? 0.4 : 1.0, (r() - 0.5) * 1.2, down ? 1.4 : 0, (r() - 0.5) * 0.3, 0);
      }
    } else if (kind === 1) {
      b.hp = 320;
      b.box(r() < 0.5 ? 'rust' : 'teal', 12, 5.2, 5, 0, 2.2, 0, 0, 0, (r() - 0.5) * 0.08);
      b.box(r() < 0.5 ? 'metal' : 'rust', 12, 5.2, 5, 3, 2.1, 6.4, 0, 0.35, 0);
      if (r() < 0.6) b.box('teal', 12, 5.2, 5, 1, 7.3, 2.6, 0.03, 0.2, 0.05);
    } else if (kind === 2) {
      b.hp = 440;
      const h = 6.5 + r() * 5;
      b.box('concrete', 15, h, 1.8, 0, h / 2 - 1, 0, 0.05, 0, 0);
      b.box('concrete', 7, h * 0.5, 1.8, 11, h * 0.25 - 1, 0.6, 0.02, 0.12, 0);
      b.box('metal', 0.4, h + 3, 0.4, -6.5, (h + 3) / 2 - 1, 0.3, 0, 0, 0.12, false);
      b.hp = 0;
      b.rubble('concrete', 5, 14, 2, 3);
    } else {
      b.hp = 0;
      b.boulder(3.4 + r() * 2.4, 0, 1.2, 0);
      b.boulder(2 + r() * 1.6, 5.5 + r() * 2, 0.6, 2 - r() * 4);
      if (r() < 0.5) b.boulder(1.4 + r(), -4, 0.4, 3.5);
    }
    b.hp = 0;
  }

  return lights;
}

export function buildDesertArena(scene: THREE.Scene, phys: PhysWorld, webgpu: boolean): ArenaInfo {
  const half = PLAY_HALF;
  const wh = CONST.arena.wallHeight;
  const disposables: { dispose(): void }[] = [];
  const time = uniform(0);

  // invisible perimeter walls
  const wall = (x: number, z: number, hx: number, hz: number) =>
    phys.createCollider(RAPIER.ColliderDesc.cuboid(hx, wh, hz).setTranslation(x, wh / 2, z));
  wall(0, -half, half, 1);
  wall(0, half, half, 1);
  wall(-half, 0, 1, half);
  wall(half, 0, 1, half);
  buildHeightfield(phys);

  // ---- light ----
  scene.background = null;
  scene.fogNode = buildFog();
  const hemi = new THREE.HemisphereLight(0x8d7fc0, 0x6a4026, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffae6c, 4.2);
  sun.shadow.camera.left = -SHADOW_HALF;
  sun.shadow.camera.right = SHADOW_HALF;
  sun.shadow.camera.top = SHADOW_HALF;
  sun.shadow.camera.bottom = -SHADOW_HALF;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 800;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  // cool sky bounce from behind the sunset view, so backlit suits still read
  const fill = new THREE.DirectionalLight(0x8fa4e8, 0.9);
  fill.position.set(-SUN_DIR.x, 0.55, -SUN_DIR.z);
  scene.add(fill);

  const sky = buildSky();
  const terrain = buildTerrain();
  scene.add(sky, terrain);
  disposables.push(sky.geometry, sky.material as THREE.Material, terrain.geometry, terrain.material as THREE.Material);

  // ---- ruins ----
  const ruins = new THREE.Group();
  const builder = new RuinBuilder(phys, mulberry32(20261206));
  const lamps = buildRuins(builder);
  const ruinMeshes = builder.finish(ruins, { time }, disposables);
  scene.add(ruins, ...lamps);
  const wreckage = new Wreckage(phys, builder.destructibles, ruinMeshes, {
    concrete: new THREE.Color(0.42, 0.38, 0.34),
    metal: new THREE.Color(0.22, 0.21, 0.22),
    rust: new THREE.Color(0.36, 0.19, 0.11),
    teal: new THREE.Color(0.07, 0.2, 0.24),
  });
  scene.add(wreckage.mesh);

  // ---- ground detail ----
  const detail = new GroundDetail({ time, sunDir: SUN_DIR, wind: WIND }, builder.blockers);
  scene.add(detail.group);

  const spawnPoints: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const x = Math.cos(a) * 40;
    const z = Math.sin(a) * 40;
    spawnPoints.push(new THREE.Vector3(x, gridHeight(x, z) + 2.2, z));
  }
  const playerSpawn = new THREE.Vector3(0, gridHeight(0, 70) + 2.2, 70);
  let shadows = false;

  const arena: ArenaInfo = {
    spawnPoints,
    playerSpawn,
    roam: 62,
    groundHeight: gridHeight,
    sunDir: SUN_DIR,
    wind: WIND,
    onRuinDestroyed: null,
    update(dt, camera, focus) {
      time.value += dt;
      wreckage.update(dt);
      sky.position.copy(camera.position);
      // shadow frustum follows the player, snapped so the map does not swim
      const sx = Math.round(focus.x / 4) * 4;
      const sz = Math.round(focus.z / 4) * 4;
      sun.target.position.set(sx, terrainHeight(sx, sz), sz);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 320);
      detail.update(camera, gridHeight(focus.x, focus.z));
    },
    applyQuality(tier) {
      shadows = tier.shadowMap > 0;
      sun.castShadow = shadows;
      if (shadows && sun.shadow.mapSize.x !== tier.shadowMap) {
        sun.shadow.mapSize.set(tier.shadowMap, tier.shadowMap);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      for (const lamp of lamps) lamp.visible = tier.name !== 'lowest';
      detail.applyQuality(tier);
      wreckage.enabled = tier.destruction && webgpu;
    },
    blast(pos, strength) {
      detail.blast(pos, strength);
    },
    damageRuins(pos, radius, dmg) {
      wreckage.damageRadius(pos, radius, dmg);
    },
    damageRuinCollider(handle, dmg, from) {
      wreckage.damageCollider(handle, dmg, from);
    },
    stats() {
      const w = wreckage.stats();
      return {
        ...detail.stats(), colliders: builder.colliders, shadows,
        destructibles: w.destructibles, destroyed: w.destroyed, debris: w.chunks, destruction: wreckage.enabled,
      };
    },
    dispose() {
      detail.dispose();
      wreckage.dispose();
      for (const d of disposables) d.dispose();
      sun.shadow.map?.dispose();
    },
  };
  wreckage.onDestroyed = (d, broke) => arena.onRuinDestroyed?.(d.center, d.radius, broke);
  return arena;
}
