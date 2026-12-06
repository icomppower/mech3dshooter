// Destructible cover. Each destructible ruin piece keeps its vertex range in
// the merged ruin mesh; when it is destroyed (WebGPU tier) that range is
// collapsed, its collider removed, and the piece is replaced by fracture
// chunks simulated as rigid bodies that settle into permanent rubble.
// On other tiers the ruin stays standing and only smokes.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import type { World as PhysWorld } from '@dimforge/rapier3d-compat';

export interface Destructible {
  mat: string;
  start: number;
  count: number;
  collider: RAPIER.Collider;
  center: THREE.Vector3;
  half: THREE.Vector3;
  quat: THREE.Quaternion;
  hp: number;
  alive: boolean;
  /** Bounding radius, for cheap range tests. */
  radius: number;
}

interface Chunk {
  body: RAPIER.RigidBody | null;
  half: THREE.Vector3;
  born: number;
}

const CAPACITY = 460;
const MAX_ACTIVE = 110;
const SETTLE_AFTER = 7;
/** Debris collides with the world but not with suits (see spawn.ts). */
export const DEBRIS_GROUPS = (0x0002 << 16) | 0x0001;
export const ACTOR_GROUPS = (0x0001 << 16) | 0xfffd;

export class Wreckage {
  /** True when ruins really break apart (High tier on WebGPU). */
  enabled = false;
  destroyed = 0;
  readonly mesh: THREE.InstancedMesh;
  onDestroyed: ((d: Destructible, broke: boolean) => void) | null = null;
  private chunks: (Chunk | null)[] = new Array(CAPACITY).fill(null);
  private next = 0;
  private active: number[] = [];
  private clock = 0;
  private byCollider = new Map<number, Destructible>();
  private m4 = new THREE.Matrix4();
  private color = new THREE.Color();

  constructor(
    private phys: PhysWorld,
    private list: Destructible[],
    private ruinMeshes: Map<string, THREE.Mesh>,
    private tints: Record<string, THREE.Color>,
  ) {
    for (const d of list) this.byCollider.set(d.collider.handle, d);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.05, flatShading: true });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, CAPACITY);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.setColorAt(0, this.color.set(0xffffff));
  }

  get total(): number {
    return this.list.length;
  }

  /** Damage every destructible within `radius` of `pos`. */
  damageRadius(pos: THREE.Vector3, radius: number, dmg: number): void {
    for (const d of this.list) {
      if (!d.alive) continue;
      if (d.center.distanceTo(pos) - d.radius > radius) continue;
      this.hurt(d, dmg, pos);
    }
  }

  /** Damage the destructible that owns a physics collider (ray hits). */
  damageCollider(handle: number, dmg: number, from: THREE.Vector3): void {
    const d = this.byCollider.get(handle);
    if (d && d.alive) this.hurt(d, dmg, from);
  }

  private hurt(d: Destructible, dmg: number, from: THREE.Vector3): void {
    d.hp -= dmg;
    if (d.hp > 0) return;
    d.alive = false;
    this.destroyed += 1;
    if (this.enabled) this.shatter(d, from);
    this.onDestroyed?.(d, this.enabled);
  }

  private shatter(d: Destructible, from: THREE.Vector3): void {
    this.byCollider.delete(d.collider.handle);
    this.phys.removeCollider(d.collider, false);

    // collapse the intact piece out of the merged mesh
    const mesh = this.ruinMeshes.get(d.mat);
    if (mesh) {
      const p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = d.start; i < d.start + d.count; i++) p.setXYZ(i, d.center.x, d.center.y - 50, d.center.z);
      p.needsUpdate = true;
    }

    // fracture into a jittered grid of chunks
    const cell = 2.3;
    const n = [0, 1, 2].map((k) => Math.max(1, Math.min(6, Math.round((d.half.getComponent(k) * 2) / cell))));
    const size = new THREE.Vector3((d.half.x * 2) / n[0], (d.half.y * 2) / n[1], (d.half.z * 2) / n[2]);
    const local = new THREE.Vector3();
    const tint = this.tints[d.mat] ?? new THREE.Color(0.4, 0.38, 0.35);
    for (let ix = 0; ix < n[0]; ix++) {
      for (let iy = 0; iy < n[1]; iy++) {
        for (let iz = 0; iz < n[2]; iz++) {
          const half = new THREE.Vector3(
            (size.x / 2) * (0.7 + Math.random() * 0.28),
            (size.y / 2) * (0.7 + Math.random() * 0.28),
            (size.z / 2) * (0.7 + Math.random() * 0.28),
          );
          local.set((ix + 0.5) * size.x - d.half.x, (iy + 0.5) * size.y - d.half.y, (iz + 0.5) * size.z - d.half.z);
          const pos = local.clone().applyQuaternion(d.quat).add(d.center);
          const body = this.phys.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic()
              .setTranslation(pos.x, pos.y, pos.z)
              .setRotation({ x: d.quat.x, y: d.quat.y, z: d.quat.z, w: d.quat.w })
              .setLinearDamping(0.15)
              .setAngularDamping(0.4),
          );
          this.phys.createCollider(
            RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setCollisionGroups(DEBRIS_GROUPS).setRestitution(0.1).setFriction(0.9),
            body,
          );
          const away = pos.clone().sub(from);
          away.y = 0;
          away.normalize().multiplyScalar(4 + Math.random() * 9);
          body.setLinvel({ x: away.x, y: 3 + Math.random() * 8, z: away.z }, true);
          body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
          this.addChunk(body, half, tint);
        }
      }
    }
  }

  private addChunk(body: RAPIER.RigidBody, half: THREE.Vector3, tint: THREE.Color): void {
    const i = this.next;
    this.next = (this.next + 1) % CAPACITY;
    const old = this.chunks[i];
    if (old?.body) this.freeze(i);
    this.chunks[i] = { body, half, born: this.clock };
    this.active.push(i);
    const shade = 0.75 + Math.random() * 0.4;
    this.mesh.setColorAt(i, this.color.copy(tint).multiplyScalar(shade));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = Math.min(CAPACITY, Math.max(this.mesh.count, i + 1));
    while (this.active.length > MAX_ACTIVE) this.freeze(this.active[0]);
  }

  /** Stop simulating a chunk; it stays where it lies as rubble. */
  private freeze(i: number): void {
    const c = this.chunks[i];
    if (c?.body) {
      this.sync(i, c);
      this.phys.removeRigidBody(c.body);
      c.body = null;
    }
    const at = this.active.indexOf(i);
    if (at >= 0) this.active.splice(at, 1);
  }

  private sync(i: number, c: Chunk): void {
    const t = c.body!.translation();
    const r = c.body!.rotation();
    this.m4.compose(
      new THREE.Vector3(t.x, t.y, t.z),
      new THREE.Quaternion(r.x, r.y, r.z, r.w),
      new THREE.Vector3(c.half.x * 2, c.half.y * 2, c.half.z * 2),
    );
    this.mesh.setMatrixAt(i, this.m4);
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.active.length === 0) return;
    for (const i of [...this.active]) {
      const c = this.chunks[i]!;
      if (this.clock - c.born > SETTLE_AFTER || c.body!.translation().y < -30) this.freeze(i);
      else this.sync(i, c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  stats(): { destructibles: number; destroyed: number; chunks: number; activeChunks: number } {
    return { destructibles: this.list.length, destroyed: this.destroyed, chunks: this.mesh.count, activeChunks: this.active.length };
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
