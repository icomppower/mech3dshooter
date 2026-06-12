// Procedural arena construction: meshes into the Three scene, static
// colliders into the Rapier world.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { World as PhysWorld } from '@dimforge/rapier3d-compat';
import { CONST } from './constants';

export type ArenaKind = 'colony' | 'space' | 'jaburo';

export interface ArenaInfo {
  kind: ArenaKind;
  spawnPoints: THREE.Vector3[];
  playerSpawn: THREE.Vector3;
}

export const ARENA_GRAVITY: Record<ArenaKind, number> = {
  colony: -18,
  space: -5,
  jaburo: -18,
};

function staticBox(
  phys: PhysWorld,
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
  rotZ = 0,
): void {
  const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z);
  if (rotZ !== 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rotZ));
    desc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  }
  phys.createCollider(desc);
}

function staticCylinder(phys: PhysWorld, x: number, y: number, z: number, halfH: number, r: number): void {
  phys.createCollider(RAPIER.ColliderDesc.cylinder(halfH, r).setTranslation(x, y, z));
}

function box(
  scene: THREE.Scene,
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
  rotZ = 0,
  rotY = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.1 }),
  );
  mesh.position.set(x, y, z);
  mesh.rotation.set(0, rotY, rotZ);
  scene.add(mesh);
  return mesh;
}

function rng(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function generateArena(kind: ArenaKind, scene: THREE.Scene, phys: PhysWorld): ArenaInfo {
  const size = CONST.arena.size;
  const half = size / 2;
  const wh = CONST.arena.wallHeight;

  // invisible perimeter walls (all arenas)
  staticBox(phys, 0, wh / 2, -half, half, wh / 2, 1);
  staticBox(phys, 0, wh / 2, half, half, wh / 2, 1);
  staticBox(phys, -half, wh / 2, 0, 1, wh / 2, half);
  staticBox(phys, half, wh / 2, 0, 1, wh / 2, half);
  // ground collider (space gets one too — it acts as the platform plane)
  staticBox(phys, 0, -0.5, 0, half, 0.5, half);

  switch (kind) {
    case 'colony':
      buildColony(scene, phys, half);
      break;
    case 'space':
      buildSpace(scene, half);
      break;
    case 'jaburo':
      buildJaburo(scene, phys, half);
      break;
  }

  const spawnPoints: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    spawnPoints.push(new THREE.Vector3(Math.cos(a) * (half - 12), 2.2, Math.sin(a) * (half - 12)));
  }
  return { kind, spawnPoints, playerSpawn: new THREE.Vector3(0, 2.2, 0) };
}

function buildColony(scene: THREE.Scene, phys: PhysWorld, half: number): void {
  scene.background = new THREE.Color(0xbfc6cf);
  scene.fog = new THREE.Fog(0xbfc6cf, 60, 220);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(40, 80, 30);
  scene.add(sun);

  box(scene, half * 2, 1, half * 2, 0x9aa0a6, 0, -0.5, 0);
  // grid lines on the floor for speed perception
  const grid = new THREE.GridHelper(half * 2, 24, 0x70767d, 0x84898f);
  grid.position.y = 0.02;
  scene.add(grid);

  // large cylindrical columns
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const x = Math.cos(a) * 32;
    const z = Math.sin(a) * 32;
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(3, 3.4, 26, 16),
      new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.8 }),
    );
    col.position.set(x, 13, z);
    scene.add(col);
    staticCylinder(phys, x, 13, z, 13, 3.2);
  }

  // crates as cover
  for (let i = 0; i < 12; i++) {
    const s = rng(2.5, 5);
    const x = rng(-half + 15, half - 15);
    const z = rng(-half + 15, half - 15);
    if (Math.hypot(x, z) < 10) continue; // keep player spawn clear
    box(scene, s, s, s, 0x7d838c, x, s / 2, z, 0, rng(0, Math.PI));
    staticBox(phys, x, s / 2, z, s / 2, s / 2, s / 2);
  }
}

function buildSpace(scene: THREE.Scene, half: number): void {
  scene.background = new THREE.Color(0x04050d);
  scene.add(new THREE.AmbientLight(0x404a66, 0.9));
  const sun = new THREE.DirectionalLight(0xcfe0ff, 1.6);
  sun.position.set(-60, 50, 40);
  scene.add(sun);

  // starfield
  const starPos = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(rng(250, 420));
    starPos.set([v.x, Math.abs(v.y) * (Math.random() < 0.5 ? 1 : -0.3), v.z], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false })));

  // platform slabs roughly at fight level (the physics plane is invisible;
  // these read as the debris field you're standing on)
  for (let i = 0; i < 14; i++) {
    const w = rng(10, 22);
    const d = rng(10, 22);
    box(scene, w, 1.2, d, 0x2a2f3d, rng(-half + 10, half - 10), -0.6, rng(-half + 10, half - 10), 0, rng(0, Math.PI));
  }

  // floating debris clusters
  for (let i = 0; i < 30; i++) {
    const cluster = new THREE.Group();
    for (let j = 0; j < 4; j++) {
      const s = rng(0.8, 3.2);
      const m = box(scene, s, s * rng(0.4, 1), s * rng(0.4, 1.4), 0x3c4254, rng(-2, 2), rng(-2, 2), rng(-2, 2));
      scene.remove(m);
      cluster.add(m);
    }
    cluster.position.set(rng(-half, half), rng(4, 35), rng(-half, half));
    cluster.rotation.set(rng(0, Math.PI), rng(0, Math.PI), rng(0, Math.PI));
    scene.add(cluster);
  }
}

function buildJaburo(scene: THREE.Scene, phys: PhysWorld, half: number): void {
  scene.background = new THREE.Color(0x10160f);
  scene.fog = new THREE.Fog(0x10160f, 30, 130);
  scene.add(new THREE.HemisphereLight(0x95b08a, 0x2a2418, 0.85));
  const lamp = new THREE.DirectionalLight(0xcfe8b0, 0.9);
  lamp.position.set(20, 40, -20);
  scene.add(lamp);
  const lamp2 = new THREE.PointLight(0x88c060, 220, 120);
  lamp2.position.set(0, 14, 0);
  scene.add(lamp2);

  box(scene, half * 2, 1, half * 2, 0x5a4a36, 0, -0.5, 0);
  // low rock ceiling
  box(scene, half * 2, 2, half * 2, 0x3a352c, 0, 17, 0);

  // ramps with matching rotated colliders
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.8;
    const x = Math.cos(a) * 26;
    const z = Math.sin(a) * 26;
    const tilt = 0.28;
    box(scene, 16, 1, 9, 0x6b5a42, x, 2.2, z, tilt, a);
    // approximate the rotated ramp with its flat-tilt collider (yaw ignored —
    // close enough for cover/terrain feel)
    staticBox(phys, x, 2.2, z, 8, 0.5, 4.5, tilt);
  }

  // rock pillars
  for (let i = 0; i < 8; i++) {
    const x = rng(-half + 14, half - 14);
    const z = rng(-half + 14, half - 14);
    if (Math.hypot(x, z) < 12) continue;
    const r = rng(1.6, 3);
    const rock = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.6, r, 17, 7),
      new THREE.MeshStandardMaterial({ color: 0x4c4234, roughness: 1 }),
    );
    rock.position.set(x, 8.5, z);
    scene.add(rock);
    staticCylinder(phys, x, 8.5, z, 8.5, r * 0.8);
  }

  // reflective puddles
  for (let i = 0; i < 10; i++) {
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(rng(2, 4.5), 18),
      new THREE.MeshStandardMaterial({ color: 0x33524a, metalness: 0.95, roughness: 0.08 }),
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(rng(-half + 10, half - 10), 0.03, rng(-half + 10, half - 10));
    scene.add(puddle);
  }
}
