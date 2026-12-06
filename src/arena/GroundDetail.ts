// Instanced ground detail: dry grass, scrub and rocks scattered over the play
// area, plus drifting sand. Grass and scrub bend with the wind and are pushed
// flat by expanding blast rings (see `blast`).
import * as THREE from 'three/webgpu';
import {
  cameraPosition, dot, exp, float, fract, hash, instanceIndex, length, max, mix, normalize, positionLocal,
  positionWorld, pow, sin, smoothstep, texture, transformNormalToView, uniform, uniformArray, uv, varying, vec2, vec3,
} from 'three/tsl';
import { getNoiseTexture } from '../render/textures';
import type { Tier } from '../render/quality';
import { APRON_RADIUS, PLAY_HALF, PLAY_SIZE, fbm, gridHeight, mulberry32 } from './terrain';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const CHUNK = 50;
const GRASS_TOTAL = 90000;
const SCRUB_TOTAL = 5200;
const ROCK_TOTAL = 2600;
const SAND_TOTAL = 4500;
const MAX_BLASTS = 4;
const BLAST_SPEED = 42;

export interface Blocker {
  x: number;
  z: number;
  r: number;
}

export interface DetailEnv {
  time: N;
  sunDir: THREE.Vector3;
  wind: THREE.Vector3;
}

function tuftGeometry(blades: number, width: number, lean: number, seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const yaw = rng() * Math.PI * 2;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const px = -dz;
    const pz = dx;
    const h = 0.65 + rng() * 0.35;
    const out = lean * (0.35 + rng() * 0.9);
    const ox = dx * 0.07 * rng();
    const oz = dz * 0.07 * rng();
    const base = pos.length / 3;
    const rows = [0, 0.5, 1];
    for (const t of rows) {
      const w = width * (1 - t * 0.8) * 0.5;
      const cx = ox + dx * out * t * t;
      const cz = oz + dz * out * t * t;
      const sides = t === 1 ? [0] : [-1, 1];
      for (const s of sides) {
        pos.push(cx + px * w * s, h * t, cz + pz * w * s);
        const n = new THREE.Vector3(dx * 0.4, 1, dz * 0.4).normalize();
        nor.push(n.x, n.y, n.z);
        uvs.push(s * 0.5 + 0.5, t);
      }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

function rockGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    // jitter keyed on position so shared corners stay welded
    const k = 0.72 + 0.5 * fbm(x * 1.9 + seed, z * 1.9 + y * 2.3, 2);
    p.setXYZ(i, x * k, y * k * 0.7, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

interface Layer {
  meshes: THREE.InstancedMesh[];
  centers: THREE.Vector2[];
}

export class GroundDetail {
  readonly group = new THREE.Group();
  private grass: Layer = { meshes: [], centers: [] };
  private scrub: Layer = { meshes: [], centers: [] };
  private rocks: THREE.InstancedMesh;
  private sand: THREE.InstancedMesh;
  private blasts: THREE.Vector4[] = [];
  private blastIndex = 0;
  private blastUniform: N;
  private groundY = uniform(0);
  private range = 420;
  private density = 1;
  private disposables: { dispose(): void }[] = [];

  constructor(private env: DetailEnv, blockers: Blocker[]) {
    for (let i = 0; i < MAX_BLASTS; i++) this.blasts.push(new THREE.Vector4(0, 0, -1000, 0));
    this.blastUniform = uniformArray(this.blasts);

    const blocked = (x: number, z: number): boolean => {
      for (const b of blockers) {
        const dx = x - b.x;
        const dz = z - b.z;
        if (dx * dx + dz * dz < b.r * b.r) return true;
      }
      return false;
    };

    // ---- dry grass ----
    const grassGeo = tuftGeometry(5, 0.085, 0.42, 11);
    const grassMat = this.bladeMaterial(
      vec3(0.2, 0.15, 0.07), vec3(0.74, 0.58, 0.3), vec3(0.5, 0.52, 0.24), 0.55,
    );
    this.scatter(this.grass, grassGeo, grassMat, GRASS_TOTAL, 101, (x, z, rng) => {
      const r = Math.hypot(x, z);
      if (r < APRON_RADIUS - 3 && rng() > 0.03) return 0;
      if (blocked(x, z)) return 0;
      // clumps: dense patches with bare sand between
      const clump = fbm(x * 0.021 + 40, z * 0.021 - 12, 3);
      if (clump < 0.4 + rng() * 0.16) return 0;
      return 0.55 + rng() * 0.85 + (clump - 0.5) * 0.8;
    });

    // ---- scrub ----
    const scrubGeo = tuftGeometry(11, 0.3, 0.75, 29);
    const scrubMat = this.bladeMaterial(
      vec3(0.17, 0.13, 0.08), vec3(0.46, 0.4, 0.2), vec3(0.5, 0.32, 0.16), 0.28,
    );
    this.scatter(this.scrub, scrubGeo, scrubMat, SCRUB_TOTAL, 202, (x, z, rng) => {
      if (Math.hypot(x, z) < APRON_RADIUS + 4 || blocked(x, z)) return 0;
      if (fbm(x * 0.012 - 7, z * 0.012 + 31, 2) < 0.42 + rng() * 0.2) return 0;
      return 1.1 + rng() * 1.5;
    });

    // ---- rocks ----
    const rockGeo = rockGeometry(3);
    const noise = getNoiseTexture();
    const rockMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, flatShading: true });
    const rockTint = texture(noise, positionWorld.xz.mul(0.02)).r;
    rockMat.colorNode = mix(vec3(0.3, 0.22, 0.17), vec3(0.52, 0.42, 0.32), rockTint);
    const rng = mulberry32(303);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const rockList: THREE.Matrix4[] = [];
    let guard = 0;
    while (rockList.length < ROCK_TOTAL && guard++ < ROCK_TOTAL * 20) {
      const x = (rng() * 2 - 1) * (PLAY_HALF + 40);
      const z = (rng() * 2 - 1) * (PLAY_HALF + 40);
      if (Math.hypot(x, z) < APRON_RADIUS + 2 || blocked(x, z)) continue;
      const big = rng() < 0.08;
      const s = big ? 0.7 + rng() * 0.9 : 0.12 + rng() * 0.4;
      e.set(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6);
      q.setFromEuler(e);
      m4.compose(
        new THREE.Vector3(x, gridHeight(x, z) + s * 0.12, z),
        q,
        new THREE.Vector3(s * (0.8 + rng() * 0.6), s * (0.6 + rng() * 0.5), s * (0.8 + rng() * 0.6)),
      );
      rockList.push(m4.clone());
    }
    this.rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockList.length);
    rockList.forEach((m, i) => this.rocks.setMatrixAt(i, m));
    this.rocks.instanceMatrix.needsUpdate = true;
    this.rocks.frustumCulled = false;
    this.rocks.receiveShadow = true;
    this.rocks.userData.full = rockList.length;
    this.group.add(this.rocks);
    this.disposables.push(rockGeo, rockMat, grassGeo, grassMat, scrubGeo, scrubMat);

    // ---- drifting sand ----
    this.sand = this.buildSand();
    this.group.add(this.sand);
  }

  /** Shared grass/scrub material: gradient blades, wind sway, blast bending. */
  private bladeMaterial(root: N, tipDry: N, tipGreen: N, flex: number): THREE.MeshLambertNodeMaterial {
    const env = this.env;
    const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    const p = positionLocal; // instancing is already applied at this point
    const h = uv().y;
    const w = h.mul(h);
    const phase = p.x.mul(0.08).add(p.z.mul(0.06));
    const gust = sin(env.time.mul(0.7).add(p.x.mul(0.021)).add(p.z.mul(0.016))).mul(0.5).add(0.5);
    const sway = sin(env.time.mul(1.6).add(phase)).mul(0.5)
      .add(sin(env.time.mul(3.7).add(phase.mul(2.3))).mul(0.2))
      .mul(gust.mul(0.8).add(0.3))
      .add(gust.mul(0.55));
    let offset: N = vec3(env.wind.x, 0, env.wind.z).mul(sway);
    for (let i = 0; i < MAX_BLASTS; i++) {
      const b = this.blastUniform.element(i);
      const d = p.xz.sub(b.xy);
      const dist = length(d).add(0.001);
      const age = env.time.sub(b.z);
      const ring = dist.sub(age.mul(BLAST_SPEED)).div(7);
      const amount = exp(ring.mul(ring).negate())
        .mul(b.w)
        .mul(max(float(1).sub(age.div(1.8)), 0))
        .div(dist.mul(0.02).add(1));
      offset = offset.add(vec3(d.x.div(dist), -0.4, d.y.div(dist)).mul(amount.mul(2.6)));
    }
    mat.positionNode = p.add(offset.mul(w).mul(flex));

    const patch = texture(getNoiseTexture(), positionWorld.xz.mul(0.011)).r;
    const tip = mix(tipDry, tipGreen, smoothstep(0.45, 0.7, patch));
    mat.colorNode = mix(root, tip, h);
    // shade like the ground under it: a fixed up normal, no back-face flip
    mat.normalNode = transformNormalToView(vec3(0, 1, 0));
    // backlit tips: low sun shining through the blades toward the camera
    const view = normalize(positionWorld.sub(cameraPosition));
    const back = pow(max(dot(view, vec3(env.sunDir.x, env.sunDir.y, env.sunDir.z)), 0), 3);
    mat.emissiveNode = vec3(0.55, 0.3, 0.1).mul(back).mul(w).mul(0.5);
    return mat;
  }

  private scatter(
    layer: Layer,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    total: number,
    seed: number,
    scaleAt: (x: number, z: number, rng: () => number) => number,
  ): void {
    const rng = mulberry32(seed);
    const cells = PLAY_SIZE / CHUNK;
    const perChunk = Math.ceil(total / (cells * cells));
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let cz = 0; cz < cells; cz++) {
      for (let cx = 0; cx < cells; cx++) {
        const x0 = -PLAY_HALF + cx * CHUNK;
        const z0 = -PLAY_HALF + cz * CHUNK;
        const list: THREE.Matrix4[] = [];
        // rejection sampling keeps instance order random, so trimming the
        // count for lower tiers thins the patch evenly
        for (let i = 0; i < perChunk * 3 && list.length < perChunk; i++) {
          const x = x0 + rng() * CHUNK;
          const z = z0 + rng() * CHUNK;
          const s = scaleAt(x, z, rng);
          if (s <= 0) continue;
          q.setFromAxisAngle(up, rng() * Math.PI * 2);
          m4.compose(new THREE.Vector3(x, gridHeight(x, z) - 0.06, z), q, new THREE.Vector3(s, s * (0.8 + rng() * 0.5), s));
          list.push(m4.clone());
        }
        if (list.length === 0) continue;
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.computeBoundingBox();
        mesh.receiveShadow = true;
        mesh.userData.full = list.length;
        layer.meshes.push(mesh);
        layer.centers.push(new THREE.Vector2(x0 + CHUNK / 2, z0 + CHUNK / 2));
        this.group.add(mesh);
      }
    }
  }

  private buildSand(): THREE.InstancedMesh {
    const env = this.env;
    const mat = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const s1 = hash(instanceIndex);
    const s2 = hash(instanceIndex.add(7919));
    const s3 = hash(instanceIndex.add(104729));
    const box = vec3(150, 1, 150);
    const drift = vec3(env.wind.x, 0, env.wind.z).mul(env.time.mul(s2.mul(7).add(7)));
    const base = vec3(s1, 0, s3).mul(box).add(drift);
    const rel = fract(base.sub(cameraPosition).div(box).add(0.5)).sub(0.5).mul(box);
    const y = pow(s2, 2.4).mul(15).add(sin(env.time.mul(1.3).add(s1.mul(40))).mul(0.5)).add(0.25);
    const pos = vec3(cameraPosition.x.add(rel.x), this.groundY.add(y), cameraPosition.z.add(rel.z));
    mat.positionNode = pos;
    mat.scaleNode = vec2(0.17, 0.05).mul(s3.mul(0.9).add(0.5));

    const toGrain = pos.sub(cameraPosition);
    const dist = length(toGrain);
    const scatter = pow(max(dot(toGrain.div(dist), vec3(env.sunDir.x, env.sunDir.y, env.sunDir.z)), 0), 3);
    const fade = varying(smoothstep(2, 9, dist).mul(smoothstep(74, 48, dist)));
    const glow = varying(scatter.mul(1.1).add(0.18));
    const soft = smoothstep(1, 0.15, length(uv().sub(0.5)).mul(2));
    mat.colorNode = vec3(1, 0.7, 0.42).mul(glow);
    mat.opacityNode = soft.mul(fade).mul(0.42);

    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, SAND_TOTAL);
    mesh.frustumCulled = false;
    mesh.userData.full = SAND_TOTAL;
    this.disposables.push(mesh.geometry, mat);
    return mesh;
  }

  /** Push the grass outward in an expanding ring from `pos`. */
  blast(pos: THREE.Vector3, strength: number): void {
    const b = this.blasts[this.blastIndex];
    this.blastIndex = (this.blastIndex + 1) % MAX_BLASTS;
    b.set(pos.x, pos.z, this.env.time.value, strength);
  }

  applyQuality(tier: Tier): void {
    this.density = tier.grassDensity;
    this.range = tier.detailRange;
    for (const layer of [this.grass, this.scrub]) {
      for (const mesh of layer.meshes) mesh.count = Math.max(1, Math.ceil(mesh.userData.full * this.density));
    }
    this.rocks.count = Math.ceil(this.rocks.userData.full * Math.max(0.35, this.density));
    this.rocks.castShadow = tier.shadowMap > 0;
    this.sand.count = Math.ceil(SAND_TOTAL * tier.sandDensity);
  }

  update(camera: THREE.Camera, groundY: number): void {
    this.groundY.value = groundY;
    const cx = camera.position.x;
    const cz = camera.position.z;
    const limit = this.range + CHUNK * 0.75;
    for (const layer of [this.grass, this.scrub]) {
      for (let i = 0; i < layer.meshes.length; i++) {
        const c = layer.centers[i];
        layer.meshes[i].visible = Math.hypot(c.x - cx, c.y - cz) < limit;
      }
    }
  }

  stats(): { grass: number; scrub: number; rocks: number; sand: number; chunks: number } {
    const sum = (l: Layer) => l.meshes.reduce((n, m) => n + (m.visible ? m.count : 0), 0);
    return {
      grass: sum(this.grass),
      scrub: sum(this.scrub),
      rocks: this.rocks.count,
      sand: this.sand.count,
      chunks: this.grass.meshes.length + this.scrub.meshes.length,
    };
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const layer of [this.grass, this.scrub]) for (const m of layer.meshes) m.dispose();
    this.rocks.dispose();
    this.sand.dispose();
  }
}
