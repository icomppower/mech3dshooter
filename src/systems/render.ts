// Mesh ↔ Transform sync plus all transient VFX (explosions, afterimages,
// vent steam, hit sparks, saber arcs).
import * as THREE from 'three/webgpu';
import { defineQuery, hasComponent } from 'bitecs';
import { Projectile, Transform } from '../components';
import { createExplosionMesh, createSaberArcMesh, makeGhost } from '../game/MeshFactory';
import type { Game } from '../game/types';

const transformQuery = defineQuery([Transform]);

interface VfxItem {
  obj: THREE.Object3D;
  t: number;
  dur: number;
  tick: (obj: THREE.Object3D, t: number, dt: number) => void;
}

export class Vfx {
  private items: VfxItem[] = [];
  private scene: THREE.Scene | null = null;

  attach(scene: THREE.Scene): void {
    this.clear();
    this.scene = scene;
  }

  add(obj: THREE.Object3D, dur: number, tick: VfxItem['tick']): void {
    if (!this.scene) return;
    this.scene.add(obj);
    this.items.push({ obj, t: 0, dur, tick });
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      if (it.t >= it.dur) {
        this.scene?.remove(it.obj);
        this.items.splice(i, 1);
      } else {
        it.tick(it.obj, it.t / it.dur, dt);
      }
    }
  }

  clear(): void {
    if (this.scene) for (const it of this.items) this.scene.remove(it.obj);
    this.items = [];
  }
}

function setOpacity(obj: THREE.Object3D, opacity: number): void {
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.Material;
      m.transparent = true;
      m.opacity = opacity;
    }
  });
}

export function spawnExplosion(g: Game, pos: THREE.Vector3, scale = 1): void {
  const mesh = createExplosionMesh();
  mesh.position.copy(pos);
  g.arena?.blast(pos, scale);
  g.scene.postfx.kick(scale * 0.7);
  g.vfx.add(mesh, 0.5, (obj, t) => {
    obj.scale.setScalar(0.4 + t * 4.2 * scale);
    setOpacity(obj, 0.95 * (1 - t));
  });
}

export function spawnHitSpark(g: Game, pos: THREE.Vector3): void {
  // 8 yellow line segments emanating from the impact point
  const positions = new Float32Array(8 * 2 * 3);
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) dirs.push(new THREE.Vector3().randomDirection());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0xffe34d, transparent: true }),
  );
  lines.position.copy(pos);
  g.vfx.add(lines, 0.2, (obj, t) => {
    const pos2 = (obj as THREE.LineSegments).geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 8; i++) {
      const inner = dirs[i].clone().multiplyScalar(t * 1.6);
      const outer = dirs[i].clone().multiplyScalar(t * 1.6 + 0.5);
      pos2.setXYZ(i * 2, inner.x, inner.y, inner.z);
      pos2.setXYZ(i * 2 + 1, outer.x, outer.y, outer.z);
    }
    pos2.needsUpdate = true;
    ((obj as THREE.LineSegments).material as THREE.LineBasicMaterial).opacity = 1 - t;
  });
}

export function spawnVentSteam(g: Game, pos: THREE.Vector3, rotY: number): void {
  // 20 small white cubes burst from the backpack and fall under gravity
  const group = new THREE.Group();
  const cubes: { v: THREE.Vector3 }[] = [];
  const back = new THREE.Vector3(-Math.sin(rotY), 0, -Math.cos(rotY));
  for (let i = 0; i < 20; i++) {
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }),
    );
    cube.position.copy(pos).add(new THREE.Vector3(0, 0.6, 0)).add(back.clone().multiplyScalar(0.6));
    group.add(cube);
    cubes.push({
      v: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 4 + 1, (Math.random() - 0.5) * 4).add(
        back.clone().multiplyScalar(3),
      ),
    });
  }
  g.vfx.add(group, 1.0, (obj, t, dt) => {
    obj.children.forEach((c, i) => {
      cubes[i].v.y -= 14 * dt;
      c.position.addScaledVector(cubes[i].v, dt);
      ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
    });
  });
}

export function spawnAfterimage(g: Game): void {
  const src = g.meshes.get(g.player.eid);
  if (!src) return;
  const ghost = makeGhost(src);
  ghost.position.copy(src.position);
  ghost.rotation.copy(src.rotation);
  g.vfx.add(ghost, 0.3, (obj, t) => setOpacity(obj, 0.35 * (1 - t)));
}

export function spawnSaberArc(g: Game): void {
  const arc = createSaberArcMesh();
  g.vfx.add(arc, 0.3, (obj, t) => {
    const src = g.meshes.get(g.player.eid);
    if (!src) return;
    obj.position.copy(src.position).add(new THREE.Vector3(0, 0.4, 0));
    obj.rotation.set(-Math.PI / 2 + 0.35, 0, 0);
    obj.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), src.rotation.y + Math.PI * (0.7 - t * 1.1));
    ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t * 0.7);
  });
}

export function renderSystem(g: Game, dt: number): void {
  const ents = transformQuery(g.world);
  for (const eid of ents) {
    const mesh = g.meshes.get(eid);
    if (!mesh) continue;
    mesh.position.set(Transform.x[eid], Transform.y[eid], Transform.z[eid]);
    // projectiles keep their spawn-time quaternion (pitched along velocity)
    if (!hasComponent(g.world, Projectile, eid)) mesh.rotation.y = Transform.rotY[eid];
  }
  g.vfx.update(dt);
}
