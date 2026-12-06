// Mesh ↔ Transform sync plus all transient VFX (explosions, afterimages,
// vent steam, hit sparks, saber arcs).
import * as THREE from 'three/webgpu';
import { defineQuery, hasComponent } from 'bitecs';
import { Projectile, Transform } from '../components';
import { createSaberArcMesh, makeGhost } from '../game/MeshFactory';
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

const blobGeo = new THREE.IcosahedronGeometry(1, 1);
const ringGeo = new THREE.TorusGeometry(1, 0.06, 5, 40).rotateX(Math.PI / 2);
const bitGeo = new THREE.BoxGeometry(1, 1, 1);
const bitMat = new THREE.MeshStandardMaterial({ color: 0x1c1a19, roughness: 0.9 });
const HOT = new THREE.Color(7, 4.2, 1.6);
const WARM = new THREE.Color(3.2, 0.9, 0.18);
const DARK = new THREE.Color(0.25, 0.06, 0.03);

/** Layered blast: flash, fireball, shock ring, debris and a puff of smoke. */
export function spawnExplosion(g: Game, pos: THREE.Vector3, scale = 1): void {
  g.arena?.blast(pos, scale);
  g.scene.postfx.kick(scale * 0.7);
  g.fx.shake(Math.min(0.5, scale * 0.07));
  const group = new THREE.Group();
  group.position.copy(pos);
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

  const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 7, 4), ...additive });
  const flash = new THREE.Mesh(blobGeo, flashMat);
  group.add(flash);

  const fireMat = new THREE.MeshBasicMaterial({ color: HOT.clone(), ...additive });
  const fire: { mesh: THREE.Mesh; dir: THREE.Vector3; size: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const mesh = new THREE.Mesh(blobGeo, fireMat);
    const dir = new THREE.Vector3().randomDirection();
    dir.y = Math.abs(dir.y) * 0.8;
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    fire.push({ mesh, dir, size: 0.7 + Math.random() * 0.6 });
    group.add(mesh);
  }

  const smokeMat = new THREE.MeshBasicMaterial({ color: 0x1a1718, transparent: true, depthWrite: false, opacity: 0 });
  const smoke: { mesh: THREE.Mesh; dir: THREE.Vector3; size: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(blobGeo, smokeMat);
    const dir = new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.8 + Math.random(), (Math.random() - 0.5) * 1.4);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    smoke.push({ mesh, dir, size: 0.8 + Math.random() * 0.7 });
    group.add(mesh);
  }

  const ground = g.arena ? g.arena.groundHeight(pos.x, pos.z) : 0;
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.8, 0.7), ...additive });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = pos.y - ground < 4;
  ring.position.y = ground - pos.y + 0.4;
  group.add(ring);

  const bits: { mesh: THREE.Mesh; v: THREE.Vector3 }[] = [];
  for (let i = 0; i < 7; i++) {
    const mesh = new THREE.Mesh(bitGeo, bitMat);
    mesh.scale.setScalar((0.1 + Math.random() * 0.22) * Math.sqrt(scale));
    const v = new THREE.Vector3().randomDirection().multiplyScalar(6 + Math.random() * 9 * Math.sqrt(scale));
    v.y = Math.abs(v.y) + 4;
    bits.push({ mesh, v });
    group.add(mesh);
  }

  const life = 1.5;
  g.vfx.add(group, life, (_obj, t, dt) => {
    const time = t * life;
    // flash: gone in a tenth of a second
    const f = Math.min(1, time / 0.12);
    flash.scale.setScalar(scale * (0.7 + f * 1.9));
    flashMat.opacity = 1 - f;
    flash.visible = f < 1;
    // fireball: swells, cools from white-hot to dull red
    const k = Math.min(1, time / 0.55);
    const grow = 1 - (1 - k) * (1 - k);
    fireMat.color.copy(HOT).lerp(WARM, Math.min(1, k * 1.8)).lerp(DARK, Math.max(0, k * 2 - 1));
    fireMat.opacity = 1 - k * k;
    for (const b of fire) {
      b.mesh.visible = k < 1;
      b.mesh.position.copy(b.dir).multiplyScalar(scale * 0.9 * grow);
      b.mesh.scale.setScalar(scale * b.size * (0.5 + grow * 0.95));
    }
    // smoke: rises out of the fireball and thins
    const sm = Math.min(1, time / life);
    smokeMat.opacity = Math.min(1, time / 0.25) * 0.5 * (1 - sm);
    for (const b of smoke) {
      b.mesh.position.copy(b.dir).multiplyScalar(scale * (0.6 + sm * 2.6));
      b.mesh.scale.setScalar(scale * b.size * (0.7 + sm * 1.5));
    }
    const r = Math.min(1, time / 0.45);
    ring.scale.set(scale * (1 + r * 5.5), 1, scale * (1 + r * 5.5));
    ringMat.opacity = 1 - r;
    for (const b of bits) {
      b.v.y -= 22 * dt;
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += dt * 9;
      b.mesh.rotation.z += dt * 7;
      b.mesh.visible = time < 1.1;
    }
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

export function spawnSaberArc(g: Game, combo = 0): void {
  const arc = createSaberArcMesh();
  g.vfx.add(arc, 0.28, (obj, t) => {
    const src = g.meshes.get(g.player.eid);
    if (!src) return;
    obj.position.copy(src.position).add(new THREE.Vector3(0, 0.5, 0));
    if (combo === 2) {
      // overhead finisher: a vertical arc in front of the suit
      obj.rotation.set(0, src.rotation.y + Math.PI / 2, Math.PI * (0.75 - t * 1.0));
      obj.scale.setScalar(1.25);
    } else {
      const d = combo === 0 ? 1 : -1;
      obj.rotation.set(-Math.PI / 2 + 0.3 * d, 0, 0);
      obj.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), src.rotation.y + Math.PI * (0.5 - 0.42 + d * (0.25 - t * 0.9)));
    }
    ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t * 0.7);
  });
}

const beamAxis = new THREE.Vector3(0, 1, 0);

/** Thick beam between two points that flares and thins out (mega-beams). */
export function spawnBeamFlash(g: Game, from: THREE.Vector3, to: THREE.Vector3, radius: number, color = 0x66ffd0, dur = 0.5): void {
  const len = from.distanceTo(to);
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(5), transparent: true, depthWrite: false }),
  );
  const glow = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(3), transparent: true, opacity: 0.55, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }),
  );
  group.add(core, glow);
  group.position.copy(from).lerp(to, 0.5);
  group.quaternion.setFromUnitVectors(beamAxis, to.clone().sub(from).normalize());
  g.vfx.add(group, dur, (_obj, t) => {
    const k = (1 - t) * (1 - t);
    core.scale.set(radius * 0.45 * k + 0.01, len, radius * 0.45 * k + 0.01);
    glow.scale.set(radius * (0.6 + 0.6 * k), len, radius * (0.6 + 0.6 * k));
    (core.material as THREE.MeshBasicMaterial).opacity = k;
    (glow.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t);
  });
}

/** Hex-ish flash in front of the suit when the shield comes up. */
export function spawnShieldFlash(g: Game): void {
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.9, 6),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x7fd8ff).multiplyScalar(2.2), transparent: true, opacity: 0.6, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }),
  );
  g.vfx.add(disc, 0.7, (obj, t) => {
    const src = g.meshes.get(g.player.eid);
    if (!src) return;
    const rot = src.rotation.y;
    obj.position.set(src.position.x + Math.sin(rot) * 1.5, src.position.y + 0.5, src.position.z + Math.cos(rot) * 1.5);
    obj.rotation.set(0, rot, t * 0.6);
    const perfect = t < 0.36;
    obj.scale.setScalar(perfect ? 1.15 : 1);
    ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (perfect ? 0.75 : 0.35) * (1 - t * 0.6);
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
