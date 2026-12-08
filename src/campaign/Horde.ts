// Campaign foot soldiers. A crowd of light walkers that swarm the player:
// no physics bodies and no per-soldier meshes (four instanced draws for the
// lot), so a hundred of them cost about as much as three ordinary enemies.
// Each one is still an ECS entity with Hittable, so every player weapon,
// the lock-on and homing rounds work on them unchanged.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addComponent, addEntity, removeEntity } from 'bitecs';
import { DamageType, Grunt, Health, Hittable, Transform, type DamageTypeId } from '../components';
import { damagePlayer, spawnProjectile, staticHit } from '../systems/combat';
import type { Game } from '../game/types';

export const GruntKind = { Trooper: 0, Gunner: 1, Brute: 2 } as const;
export type GruntKindId = (typeof GruntKind)[keyof typeof GruntKind];

export interface GruntStats {
  hp: number;
  speed: number;
  /** Melee reach, or 0 for a ranged soldier. */
  reach: number;
  damage: number;
  windup: number;
  cooldown: number;
  /** Ranged soldiers hold this distance. */
  prefer: number;
  scale: number;
  radius: number;
  score: number;
}

export const GRUNTS: GruntStats[] = [
  { hp: 90, speed: 9.5, reach: 3.4, damage: 8, windup: 0.55, cooldown: 1.9, prefer: 0, scale: 1.3, radius: 1.4, score: 20 },
  { hp: 60, speed: 7.5, reach: 0, damage: 10, windup: 0.55, cooldown: 3.2, prefer: 24, scale: 1.25, radius: 1.35, score: 25 },
  { hp: 560, speed: 6.4, reach: 4.8, damage: 40, windup: 0.85, cooldown: 2.8, prefer: 0, scale: 1.75, radius: 1.9, score: 80 },
];

const MAX = 128;
const S_ADVANCE = 0;
const S_WINDUP = 1;
const S_RECOVER = 2;
const S_DYING = 3;
const FREE = 255;
const DIE_TIME = 0.6;
const CELL = 3;

// ---------- models: merged primitives with vertex colours ----------

function part(geo: THREE.BufferGeometry, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  if (rx || ry || rz) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geo.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg);

function trooperGeo(): THREE.BufferGeometry {
  const A = 0x6d7350; // olive plate
  const D = 0x2d3027;
  const STEEL = 0xc9ced6;
  return mergeGeometries([
    part(box(1.0, 0.8, 0.8), A, 0, 0.25, 0.02, 0.12),
    part(box(0.62, 0.32, 0.5), D, 0, -0.27, 0),
    part(new THREE.SphereGeometry(0.34, 10, 6), A, 0, 0.86, 0.08),
    part(box(0.36, 0.3, 0.56), A, -0.7, 0.52, 0),
    part(box(0.36, 0.3, 0.56), A, 0.7, 0.52, 0),
    part(box(0.22, 0.7, 0.24), D, -0.72, 0.05, 0.05),
    part(box(0.22, 0.7, 0.24), D, 0.72, 0.05, 0.12, -0.5),
    part(box(0.08, 0.16, 1.5), STEEL, 0.72, -0.12, 0.95),
    part(box(0.6, 0.5, 0.3), D, 0, 0.3, -0.52),
    part(cyl(0.02, 0.02, 0.6, 4), D, -0.2, 1.3, -0.1),
  ]);
}

function gunnerGeo(): THREE.BufferGeometry {
  const A = 0x4f6076; // slate blue
  const D = 0x23272f;
  return mergeGeometries([
    part(box(0.86, 0.78, 0.7), A, 0, 0.25, 0, 0.06),
    part(box(0.56, 0.3, 0.46), D, 0, -0.27, 0),
    part(box(0.44, 0.36, 0.48), A, 0, 0.84, 0.06),
    part(box(0.3, 0.26, 0.46), A, -0.6, 0.5, 0),
    part(box(0.3, 0.26, 0.46), A, 0.6, 0.5, 0),
    part(box(0.2, 0.6, 0.22), D, -0.6, 0.12, 0.2, -0.9),
    part(box(0.2, 0.6, 0.22), D, 0.6, 0.12, 0.2, -0.9),
    part(cyl(0.09, 0.11, 1.9, 8), D, 0.34, 0.32, 0.95, Math.PI / 2),
    part(box(0.26, 0.3, 0.6), A, 0.34, 0.3, 0.3),
    part(box(0.5, 0.7, 0.3), D, 0, 0.3, -0.48),
    part(cyl(0.02, 0.02, 0.9, 4), D, 0.22, 1.4, -0.1),
  ]);
}

function bruteGeo(): THREE.BufferGeometry {
  const A = 0x8c4a35; // rust
  const D = 0x2c2523;
  const STEEL = 0x9aa0a8;
  return mergeGeometries([
    part(box(1.3, 0.95, 0.9), A, 0, 0.28, 0, 0.1),
    part(box(0.74, 0.32, 0.56), D, 0, -0.27, 0),
    part(box(0.4, 0.3, 0.42), D, 0, 0.92, 0.12),
    part(new THREE.SphereGeometry(0.42, 8, 6), A, -0.86, 0.62, 0),
    part(new THREE.SphereGeometry(0.42, 8, 6), A, 0.86, 0.62, 0),
    part(box(0.3, 0.8, 0.3), D, -0.88, 0, 0.1),
    part(box(0.3, 0.8, 0.3), D, 0.88, 0, 0.1),
    part(box(1.0, 1.35, 0.12), STEEL, -0.7, 0.05, 0.62, 0, 0.25),
    part(cyl(0.07, 0.07, 1.5, 6), D, 0.9, 0.1, 0.6, Math.PI / 2.4),
    part(box(0.5, 0.5, 0.5), STEEL, 0.9, 0.42, 1.25, 0.4),
    part(box(0.8, 0.7, 0.36), D, 0, 0.35, -0.6),
  ]);
}

function legGeo(): THREE.BufferGeometry {
  const D = 0x33362f;
  // pivot at the hip: the leg hangs below the origin
  return mergeGeometries([
    part(box(0.28, 0.9, 0.34), D, 0, -0.45, 0),
    part(box(0.34, 0.14, 0.56), D, 0, -0.83, 0.1),
  ]);
}

const VISOR = [new THREE.Color(5, 0.5, 0.25), new THREE.Color(4.5, 2.2, 0.3), new THREE.Color(5, 0.3, 2.4)];
const WHITE = new THREE.Color(1, 1, 1);
const HIT = new THREE.Color(4, 4, 4);
const WARN = new THREE.Color(3.2, 1.1, 0.5);
const DEAD = new THREE.Color(0.25, 0.22, 0.2);

export class Horde {
  /** Called once per soldier killed by the player. */
  onKill: ((kind: GruntKindId, x: number, y: number, z: number, home: number) => void) | null = null;
  /** Multipliers for the current stage. */
  hpScale = 1;
  damageScale = 1;
  meleeTokens = 3;
  rangedTokens = 2;
  /** Shortest time between two soldiers starting a strike: the crowd takes turns. */
  strikeGap = 0.45;
  private strikeTimer = 0;
  shotGap = 0.8;
  private shotTimer = 0;
  alive = 0;

  private eid = new Int32Array(MAX).fill(-1);
  private kind = new Uint8Array(MAX);
  private state = new Uint8Array(MAX).fill(FREE);
  private x = new Float32Array(MAX);
  private y = new Float32Array(MAX);
  private z = new Float32Array(MAX);
  private rot = new Float32Array(MAX);
  private kx = new Float32Array(MAX);
  private kz = new Float32Array(MAX);
  private timer = new Float32Array(MAX);
  private cooldown = new Float32Array(MAX);
  private flash = new Float32Array(MAX);
  private stride = new Float32Array(MAX);
  private moving = new Float32Array(MAX);
  private avoid = new Float32Array(MAX);
  private side = new Int8Array(MAX);
  private home = new Int16Array(MAX);
  private slotOf = new Map<number, number>();
  private grid = new Map<number, number[]>();
  private frame = 0;
  private soundGap = 0;

  private bodies: THREE.InstancedMesh[];
  private legs: THREE.InstancedMesh;
  private visors: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private color = new THREE.Color();

  constructor(private g: Game) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.35 });
    this.bodies = [trooperGeo(), gunnerGeo(), bruteGeo()].map((geo) => this.instanced(geo, mat, MAX, true));
    this.legs = this.instanced(legGeo(), mat, MAX * 2, false);
    this.visors = this.instanced(new THREE.BoxGeometry(0.42, 0.09, 0.08), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX, false);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) mesh.setColorAt(i, WHITE);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    this.g.scene.scene.add(mesh);
    return mesh;
  }

  owns(eid: number): boolean {
    return this.slotOf.has(eid);
  }

  kindOf(eid: number): GruntKindId | -1 {
    const i = this.slotOf.get(eid);
    return i === undefined ? -1 : (this.kind[i] as GruntKindId);
  }

  spawn(kind: GruntKindId, x: number, z: number, home = -1): number {
    let i = -1;
    for (let s = 0; s < MAX; s++) {
      if (this.state[s] === FREE) {
        i = s;
        break;
      }
    }
    if (i < 0) return -1;
    const g = this.g;
    const st = GRUNTS[kind];
    const eid = addEntity(g.world);
    addComponent(g.world, Transform, eid);
    addComponent(g.world, Health, eid);
    addComponent(g.world, Hittable, eid);
    addComponent(g.world, Grunt, eid);
    Grunt.kind[eid] = kind;
    Health.hp[eid] = st.hp * this.hpScale;
    Health.max[eid] = st.hp * this.hpScale;
    Hittable.radius[eid] = st.radius;
    Hittable.yOff[eid] = 0.2;
    this.eid[i] = eid;
    this.kind[i] = kind;
    this.state[i] = S_ADVANCE;
    this.x[i] = x;
    this.z[i] = z;
    this.y[i] = this.ground(x, z) + 1.25 * st.scale;
    this.rot[i] = Math.random() * 6.28;
    this.kx[i] = 0;
    this.kz[i] = 0;
    this.timer[i] = 0;
    this.cooldown[i] = 0.6 + Math.random() * st.cooldown;
    this.flash[i] = 0;
    this.stride[i] = Math.random() * 6.28;
    this.avoid[i] = 0;
    this.side[i] = Math.random() < 0.5 ? -1 : 1;
    this.home[i] = home;
    this.slotOf.set(eid, i);
    this.alive += 1;
    this.sync(i);
    return eid;
  }

  private ground(x: number, z: number): number {
    return this.g.arena ? this.g.arena.groundHeight(x, z) : 0;
  }

  private sync(i: number): void {
    const eid = this.eid[i];
    Transform.x[eid] = this.x[i];
    Transform.y[eid] = this.y[i];
    Transform.z[eid] = this.z[i];
    Transform.rotY[eid] = this.rot[i];
  }

  /** Player damage, already scaled. */
  damage(eid: number, amount: number, dtype: DamageTypeId): void {
    const i = this.slotOf.get(eid);
    if (i === undefined) return;
    const g = this.g;
    Health.hp[eid] -= amount;
    this.flash[i] = 0.12;
    // knocked away from the player; heavier soldiers move less
    const pe = g.player.eid;
    const dx = this.x[i] - Transform.x[pe];
    const dz = this.z[i] - Transform.z[pe];
    const d = Math.hypot(dx, dz) || 1;
    const push = (dtype === DamageType.Saber ? 15 : dtype === DamageType.Explosive ? 19 : 4) / GRUNTS[this.kind[i]].scale ** 2;
    this.kx[i] += (dx / d) * push;
    this.kz[i] += (dz / d) * push;
    if (Health.hp[eid] > 0) {
      // a solid hit knocks a soldier out of its swing (brutes shrug it off)
      if (dtype !== DamageType.Beam && this.state[i] === S_WINDUP && this.kind[i] !== GruntKind.Brute) {
        this.state[i] = S_RECOVER;
        this.timer[i] = 0.5;
      }
      return;
    }
    this.kill(i, true);
  }

  private kill(i: number, byPlayer: boolean): void {
    const g = this.g;
    const eid = this.eid[i];
    const kind = this.kind[i] as GruntKindId;
    if (g.player.lock === eid) g.player.lock = -1;
    this.slotOf.delete(eid);
    removeEntity(g.world, eid);
    this.eid[i] = -1;
    this.state[i] = S_DYING;
    this.timer[i] = 0;
    this.alive -= 1;
    // thrown clear
    this.kx[i] *= 1.4;
    this.kz[i] *= 1.4;
    if (!byPlayer) return;
    g.kills += 1;
    g.score += GRUNTS[kind].score;
    if (this.soundGap <= 0) {
      this.soundGap = 0.07;
      g.sfx.play('explosion', kind === GruntKind.Brute ? 0.5 : 0.22);
    }
    this.onKill?.(kind, this.x[i], this.y[i], this.z[i], this.home[i]);
  }

  /** The survivors break and fall (stage objective complete). */
  rout(): void {
    for (let i = 0; i < MAX; i++) {
      if (this.state[i] !== FREE && this.state[i] !== S_DYING) {
        this.kx[i] = (Math.random() - 0.5) * 10;
        this.kz[i] = (Math.random() - 0.5) * 10;
        this.kill(i, false);
      }
    }
  }

  /** Nearest living soldier to a point, or -1. */
  nearest(x: number, z: number, maxDist: number): number {
    let best = -1;
    let bestD = maxDist;
    for (let i = 0; i < MAX; i++) {
      if (this.state[i] >= S_DYING) continue;
      const d = Math.hypot(this.x[i] - x, this.z[i] - z);
      if (d < bestD) {
        bestD = d;
        best = this.eid[i];
      }
    }
    return best;
  }

  /** How many living soldiers stand within `radius` of a point. */
  countNear(x: number, z: number, radius: number): number {
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.state[i] < S_DYING && Math.hypot(this.x[i] - x, this.z[i] - z) < radius) n += 1;
    }
    return n;
  }

  update(dt: number): void {
    const g = this.g;
    const pe = g.player.eid;
    const px = Transform.x[pe];
    const py = Transform.y[pe];
    const pz = Transform.z[pe];
    this.frame += 1;
    this.soundGap -= dt;
    this.strikeTimer -= dt;
    this.shotTimer -= dt;

    // spatial hash for separation
    const grid = this.grid;
    for (const list of grid.values()) list.length = 0;
    let melee = 0;
    let ranged = 0;
    for (let i = 0; i < MAX; i++) {
      const s = this.state[i];
      if (s >= S_DYING) continue;
      const key = (Math.floor(this.x[i] / CELL) + 512) * 1024 + Math.floor(this.z[i] / CELL) + 512;
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push(i);
      if (s === S_WINDUP) {
        if (GRUNTS[this.kind[i]].reach > 0) melee += 1;
        else ranged += 1;
      }
    }

    for (let i = 0; i < MAX; i++) {
      const s = this.state[i];
      if (s === FREE) continue;
      const st = GRUNTS[this.kind[i]];
      this.flash[i] = Math.max(0, this.flash[i] - dt);

      if (s === S_DYING) {
        this.timer[i] += dt;
        this.x[i] += this.kx[i] * dt;
        this.z[i] += this.kz[i] * dt;
        if (this.timer[i] >= DIE_TIME) this.state[i] = FREE;
        continue;
      }

      const dx = px - this.x[i];
      const dz = pz - this.z[i];
      const dist = Math.hypot(dx, dz) || 1e-3;
      const nx = dx / dist;
      const nz = dz / dist;
      this.cooldown[i] -= dt;
      let mx = 0;
      let mz = 0;

      if (s === S_ADVANCE) {
        this.rot[i] = turnTo(this.rot[i], Math.atan2(dx, dz), dt * 7);
        if (st.reach > 0) {
          const inReach = dist < st.reach + 0.6;
          if (inReach && this.cooldown[i] <= 0 && melee < this.meleeTokens && this.strikeTimer <= 0 && Math.abs(py - this.y[i]) < 4) {
            this.state[i] = S_WINDUP;
            this.timer[i] = st.windup;
            melee += 1;
            this.strikeTimer = this.strikeGap;
          } else if (dist > st.reach - 0.4) {
            // no opening yet: close in, then prowl round the player
            const hold = this.cooldown[i] > 0.8 && dist < st.reach + 4;
            if (hold) {
              mx = -nz * this.side[i] * 0.55;
              mz = nx * this.side[i] * 0.55;
            } else {
              mx = nx;
              mz = nz;
            }
          }
        } else {
          const far = dist > st.prefer + 5;
          const near = dist < st.prefer - 7;
          if (far) {
            mx = nx;
            mz = nz;
          } else if (near) {
            mx = -nx * 0.8;
            mz = -nz * 0.8;
          } else {
            mx = -nz * this.side[i] * 0.3;
            mz = nx * this.side[i] * 0.3;
          }
          if (!far && dist < 60 && this.cooldown[i] <= 0 && ranged < this.rangedTokens && this.shotTimer <= 0) {
            this.state[i] = S_WINDUP;
            this.timer[i] = st.windup;
            ranged += 1;
            this.shotTimer = this.shotGap;
          }
        }
      } else if (s === S_WINDUP) {
        this.rot[i] = turnTo(this.rot[i], Math.atan2(dx, dz), dt * 4);
        this.timer[i] -= dt;
        if (this.timer[i] <= 0) {
          this.state[i] = S_RECOVER;
          this.timer[i] = 0.45;
          this.cooldown[i] = st.cooldown * (0.8 + Math.random() * 0.5);
          if (st.reach > 0) {
            if (dist < st.reach + 1.2 && Math.abs(py - this.y[i]) < 4) damagePlayer(g, st.damage * this.damageScale);
          } else {
            const muzzle = new THREE.Vector3(this.x[i] + nx * 1.6, this.y[i] + 0.3, this.z[i] + nz * 1.6);
            const dir = new THREE.Vector3(px - muzzle.x + (Math.random() - 0.5) * 2.4, py + 0.6 - muzzle.y, pz - muzzle.z + (Math.random() - 0.5) * 2.4).normalize();
            spawnProjectile(g, muzzle, dir, { speed: 42, damage: st.damage * this.damageScale, range: 80, splash: 0, fromPlayer: false, kind: 'beam', color: 0xff7040 });
            if (this.soundGap <= 0) {
              this.soundGap = 0.07;
              g.sfx.play('rifle', 0.14);
            }
          }
        }
      } else {
        this.timer[i] -= dt;
        if (this.timer[i] <= 0) this.state[i] = S_ADVANCE;
      }

      // walls and wreckage: a short feeler now and then, then sidestep for a moment
      if ((mx !== 0 || mz !== 0) && (this.frame + i) % 6 === 0) {
        const len = Math.hypot(mx, mz);
        if (staticHit(g, this.x[i], this.y[i] + 0.3, this.z[i], mx / len, 0, mz / len, 2.6) >= 0) this.avoid[i] = 0.7;
      }
      if (this.avoid[i] > 0) {
        this.avoid[i] -= dt;
        const ox = mx;
        mx = -mz * this.side[i] * 0.9 - ox * 0.25;
        mz = ox * this.side[i] * 0.9 - mz * 0.25;
      }

      // keep apart from each other and off the player
      let sx = 0;
      let sz = 0;
      const cx = Math.floor(this.x[i] / CELL);
      const cz = Math.floor(this.z[i] / CELL);
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const list = grid.get((cx + a + 512) * 1024 + cz + b + 512);
          if (!list) continue;
          for (const j of list) {
            if (j === i) continue;
            const ex = this.x[i] - this.x[j];
            const ez = this.z[i] - this.z[j];
            const d = Math.hypot(ex, ez) || 0.01;
            const want = (st.radius + GRUNTS[this.kind[j]].radius) * 0.9;
            if (d < want) {
              sx += (ex / d) * (want - d);
              sz += (ez / d) * (want - d);
            }
          }
        }
      }
      if (dist < st.radius + 0.7) {
        sx -= nx * (st.radius + 0.7 - dist) * 2;
        sz -= nz * (st.radius + 0.7 - dist) * 2;
      }

      const speed = st.speed;
      const vx = mx * speed + this.kx[i] + sx * 5;
      const vz = mz * speed + this.kz[i] + sz * 5;
      this.x[i] = THREE.MathUtils.clamp(this.x[i] + vx * dt, -190, 190);
      this.z[i] = THREE.MathUtils.clamp(this.z[i] + vz * dt, -190, 190);
      const decay = Math.exp(-dt * 5);
      this.kx[i] *= decay;
      this.kz[i] *= decay;
      this.y[i] = this.ground(this.x[i], this.z[i]) + 1.25 * st.scale;
      const walk = Math.hypot(mx, mz);
      this.moving[i] += (Math.min(1, walk) - this.moving[i]) * Math.min(1, dt * 8);
      this.stride[i] += dt * speed * 1.5 * walk;
      this.sync(i);
    }
    this.draw();
  }

  private draw(): void {
    const d = this.dummy;
    const counts = [0, 0, 0];
    let legs = 0;
    let visors = 0;
    const cam = this.g.scene.camera.position;
    for (let i = 0; i < MAX; i++) {
      const s = this.state[i];
      if (s === FREE) continue;
      // a soldier standing on the camera would fill the screen
      if (Math.hypot(this.x[i] - cam.x, this.y[i] - cam.y, this.z[i] - cam.z) < 3.2 * GRUNTS[this.kind[i]].scale) continue;
      const k = this.kind[i];
      const st = GRUNTS[k];
      const body = this.bodies[k];
      const yaw = this.rot[i];
      let pitch = this.moving[i] * 0.16;
      let roll = 0;
      let lift = Math.abs(Math.sin(this.stride[i])) * 0.07 * this.moving[i];
      let scale = st.scale;
      const col = this.color.copy(WHITE);
      if (s === S_WINDUP) {
        // rears back, glowing: the tell before a strike or a shot
        const k2 = 1 - this.timer[i] / st.windup;
        pitch = -0.38 * Math.sin(k2 * Math.PI * 0.5);
        col.lerp(WARN, 0.35 + 0.65 * k2);
      } else if (s === S_RECOVER) {
        pitch = 0.4 * (this.timer[i] / 0.45);
      } else if (s === S_DYING) {
        const k2 = this.timer[i] / DIE_TIME;
        lift = Math.sin(k2 * Math.PI) * 2.2;
        pitch = -k2 * 5;
        roll = k2 * 3 * this.side[i];
        scale *= 1 - k2 * k2;
        col.copy(DEAD);
      }
      if (this.flash[i] > 0) col.lerp(HIT, this.flash[i] / 0.12);

      d.position.set(this.x[i], this.y[i] + lift, this.z[i]);
      d.rotation.set(pitch, yaw, roll, 'YXZ');
      d.scale.setScalar(scale);
      d.updateMatrix();
      const n = counts[k]++;
      body.setMatrixAt(n, d.matrix);
      body.setColorAt(n, col);

      // visor rides the head
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const hy = (k === GruntKind.Brute ? 0.94 : 0.88) * scale;
      const hz = (k === GruntKind.Brute ? 0.34 : 0.36) * scale;
      d.position.set(this.x[i] + sin * hz, this.y[i] + lift + hy, this.z[i] + cos * hz);
      d.updateMatrix();
      this.visors.setMatrixAt(visors, d.matrix);
      this.visors.setColorAt(visors, s === S_DYING ? DEAD : VISOR[k]);
      visors += 1;

      if (s !== S_DYING) {
        const swing = Math.sin(this.stride[i]) * 0.7 * this.moving[i];
        for (let side = -1; side <= 1; side += 2) {
          const ox = 0.3 * side * st.scale;
          d.position.set(this.x[i] + cos * ox, this.y[i] - 0.35 * st.scale, this.z[i] - sin * ox);
          d.rotation.set(swing * side, yaw, 0, 'YXZ');
          d.scale.setScalar(st.scale);
          d.updateMatrix();
          this.legs.setMatrixAt(legs, d.matrix);
          this.legs.setColorAt(legs, col);
          legs += 1;
        }
      }
    }
    for (let k = 0; k < 3; k++) this.commit(this.bodies[k], counts[k]);
    this.commit(this.legs, legs);
    this.commit(this.visors, visors);
  }

  private commit(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  debug(): Record<string, unknown> {
    const kinds = [0, 0, 0];
    let winding = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.state[i] < S_DYING) kinds[this.kind[i]] += 1;
      if (this.state[i] === S_WINDUP) winding += 1;
    }
    return { alive: this.alive, kinds, winding, drawn: this.bodies.map((b) => b.count) };
  }

  dispose(): void {
    for (const m of [...this.bodies, this.legs, this.visors]) {
      m.parent?.remove(m);
      m.geometry.dispose();
    }
    this.slotOf.clear();
  }
}

function turnTo(from: number, to: number, max: number): number {
  let d = to - from;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return from + THREE.MathUtils.clamp(d, -max, max);
}
