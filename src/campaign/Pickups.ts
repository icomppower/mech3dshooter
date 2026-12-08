// Things soldiers drop: repair kits, armor plates, weapon cores, energy cells
// and the short-lived Fury boost. They hover with a pillar of light over them
// so they can be found in a crowd, and fly to the suit when it comes close.
import * as THREE from 'three/webgpu';
import type { Game } from '../game/types';

export type PickupType = 'repair' | 'repairL' | 'armor' | 'rifle' | 'cannon' | 'saber' | 'energy' | 'fury';

const COLORS: Record<PickupType, number> = {
  repair: 0x4dff8a,
  repairL: 0x4dff8a,
  armor: 0x6db8ff,
  rifle: 0xffd84d,
  cannon: 0xff8a3d,
  saber: 0xff5ad0,
  energy: 0xb98cff,
  fury: 0xff3b3b,
};

const LIFE = 40;
const MAX = 36;
const pillarGeo = new THREE.CylinderGeometry(0.1, 0.1, 9, 6, 1, true).translate(0, 4.5, 0);

function glow(hex: number, k = 2.6): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
}

function build(type: PickupType): THREE.Group {
  const group = new THREE.Group();
  const hex = COLORS[type];
  const body = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: 0xe8eaee, roughness: 0.5, metalness: 0.3 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    body.add(m);
    return m;
  };
  switch (type) {
    case 'repair':
    case 'repairL': {
      add(new THREE.BoxGeometry(0.9, 0.7, 0.5), shell);
      add(new THREE.BoxGeometry(0.5, 0.16, 0.54), glow(hex));
      add(new THREE.BoxGeometry(0.16, 0.5, 0.54), glow(hex));
      if (type === 'repairL') body.scale.setScalar(1.5);
      break;
    }
    case 'armor': {
      const plate = add(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 6), new THREE.MeshStandardMaterial({ color: 0x7f93ad, roughness: 0.35, metalness: 0.8 }));
      plate.rotation.x = Math.PI / 2;
      const core = add(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 6), glow(hex));
      core.rotation.x = Math.PI / 2;
      break;
    }
    case 'rifle': {
      add(new THREE.BoxGeometry(0.16, 0.22, 1.3), shell);
      add(new THREE.BoxGeometry(0.1, 0.1, 0.7), glow(hex), 0, 0.16, 0.1);
      add(new THREE.BoxGeometry(0.14, 0.4, 0.2), shell, 0, -0.26, -0.3);
      break;
    }
    case 'cannon': {
      const tube = add(new THREE.CylinderGeometry(0.24, 0.24, 1.3, 10), shell);
      tube.rotation.x = Math.PI / 2;
      const ring = add(new THREE.CylinderGeometry(0.28, 0.28, 0.18, 10), glow(hex), 0, 0, 0.5);
      ring.rotation.x = Math.PI / 2;
      break;
    }
    case 'saber': {
      add(new THREE.CylinderGeometry(0.1, 0.1, 0.4, 8), shell, 0, -0.5, 0);
      add(new THREE.CylinderGeometry(0.06, 0.09, 1.1, 8), glow(hex, 3.4), 0, 0.25, 0);
      break;
    }
    case 'energy':
      add(new THREE.IcosahedronGeometry(0.42, 1), glow(hex));
      break;
    case 'fury':
      add(new THREE.OctahedronGeometry(0.52, 0), glow(hex, 3.4));
      break;
  }
  group.add(body);
  const pillar = new THREE.Mesh(
    pillarGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(1.6), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  group.add(pillar);
  return group;
}

interface Item {
  type: PickupType;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  age: number;
  vy: number;
  pull: boolean;
}

export class Pickups {
  items: Item[] = [];

  constructor(private g: Game, private onCollect: (type: PickupType) => void, private wanted: (type: PickupType) => boolean) {}

  drop(type: PickupType, x: number, z: number, fromY?: number): void {
    const g = this.g;
    if (this.items.length >= MAX) this.remove(0);
    const mesh = build(type);
    const ground = g.arena ? g.arena.groundHeight(x, z) : 0;
    const item: Item = { type, mesh, x, y: fromY ?? ground + 1.2, z, age: 0, vy: 7, pull: false };
    mesh.position.set(x, item.y, z);
    g.scene.scene.add(mesh);
    this.items.push(item);
  }

  private remove(i: number): void {
    const it = this.items[i];
    it.mesh.parent?.remove(it.mesh);
    this.items.splice(i, 1);
  }

  update(dt: number, px: number, py: number, pz: number): void {
    const g = this.g;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const dx = px - it.x;
      const dy = py - it.y;
      const dz = pz - it.z;
      const d = Math.hypot(dx, dy, dz);
      const wanted = this.wanted(it.type);
      if (!wanted) it.pull = false;
      if (d < 1.9 && wanted) {
        this.remove(i);
        this.onCollect(it.type);
        continue;
      }
      if (it.age > LIFE) {
        this.remove(i);
        continue;
      }
      if (d < 7.5 && it.age > 0.35 && wanted) it.pull = true;
      if (it.pull) {
        const speed = 26 + it.age * 4;
        it.x += (dx / d) * speed * dt;
        it.y += (dy / d) * speed * dt;
        it.z += (dz / d) * speed * dt;
      } else {
        // pops up out of the wreck, then hovers
        const rest = (g.arena ? g.arena.groundHeight(it.x, it.z) : 0) + 1.3;
        it.vy -= 22 * dt;
        it.y = Math.max(rest, it.y + it.vy * dt);
      }
      const bob = it.pull ? 0 : Math.sin(it.age * 3) * 0.18;
      it.mesh.position.set(it.x, it.y + bob, it.z);
      it.mesh.children[0].rotation.y = it.age * 2.4;
      // blinks before it goes
      it.mesh.visible = it.age < LIFE - 6 || Math.sin(it.age * 14) > 0;
      it.mesh.children[1].visible = !it.pull;
    }
  }

  /** Nearest pickup to a point within `maxDist`, for the autopilot. */
  nearest(x: number, z: number, maxDist: number): { x: number; z: number } | null {
    let best: Item | null = null;
    let bestD = maxDist;
    for (const it of this.items) {
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  dispose(): void {
    while (this.items.length > 0) this.remove(0);
  }
}
