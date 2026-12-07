// The player suit: a Blender-built glTF of rigid parts (no skinning), animated
// procedurally by rotating the part hierarchy — walk cycle, boost lean, recoil,
// landing squat, saber swings, charge and shield poses.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const PARTS = [
  'hips', 'torso', 'head', 'backpack',
  'shoulder_L', 'forearm_L', 'shoulder_R', 'forearm_R', 'rifle', 'shield',
  'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
] as const;
export type PartName = (typeof PARTS)[number];

export interface RigInput {
  /** Planar speed in u/s. */
  speed: number;
  /** Movement relative to facing: forward (+1 = ahead) and right. */
  forward: number;
  right: number;
  boosting: boolean;
  dashing: boolean;
  airborne: boolean;
  thrusting: boolean;
  vy: number;
  /** 0..1, saber swing progress, or -1 when idle. */
  saber: number;
  saberCombo: number;
  /** 0..1 mega-beam charge, or -1. */
  charge: number;
  /** True while the shield is raised. */
  shield: boolean;
  aiming: boolean;
}

export type SuitMaterial = 'armor' | 'slate' | 'frame' | 'accent' | 'sensor' | 'nozzle';

/** A repaint and refit of the base frame: colours, proportions, bolt-on parts. */
export interface SuitSkin {
  colors?: Partial<Record<SuitMaterial, number>>;
  /** Emissive colour of the sensors (visor, chest light). */
  sensorGlow?: number;
  /** Width / height / depth of the whole frame. */
  build?: [number, number, number];
  blade?: THREE.Color;
  flame?: THREE.Color;
  /** Bolt extra geometry onto named parts. `mat` hands back the repainted materials. */
  extras?: (part: Record<PartName, THREE.Object3D>, mat: (name: SuitMaterial) => THREE.MeshStandardMaterial) => void;
}

let template: THREE.Object3D | null = null;

export async function loadSuit(): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync('/assets/models/suit.glb');
  template = gltf.scene;
}

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

export class SuitRig {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  private part = {} as Record<PartName, THREE.Object3D>;
  private pose = {} as Record<PartName, THREE.Euler>;
  private saberBlade: THREE.Mesh;
  private flames: THREE.Mesh[] = [];
  private phase = 0;
  private lean = new THREE.Vector2();
  private recoil = 0;
  private squat = 0;
  private squatVel = 0;
  private flame = 0;
  private tmp = new THREE.Vector3();

  constructor(skin: SuitSkin = {}) {
    if (!template) throw new Error('loadSuit() must finish before creating a SuitRig');
    this.model = template.clone(true);
    this.root.add(this.model);
    // repaint: private copies of the materials, so suits do not share colours
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    const paint = (m: THREE.Material): THREE.Material => {
      const name = m.name as SuitMaterial;
      let c = mats.get(name);
      if (!c) {
        c = (m as THREE.MeshStandardMaterial).clone();
        const hex = skin.colors?.[name];
        if (hex !== undefined) c.color.setHex(hex);
        if (name === 'sensor' && skin.sensorGlow !== undefined) c.emissive.setHex(skin.sensorGlow);
        mats.set(name, c);
      }
      return c;
    };
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material);
    });
    const mat = (name: SuitMaterial): THREE.MeshStandardMaterial => {
      const m = mats.get(name);
      if (m) return m;
      const made = new THREE.MeshStandardMaterial({ color: skin.colors?.[name] ?? 0x888888, roughness: 0.5, metalness: 0.3 });
      mats.set(name, made);
      return made;
    };
    if (skin.build) this.model.scale.set(...skin.build);
    for (const name of PARTS) {
      const node = this.model.getObjectByName(name);
      if (!node) throw new Error(`suit.glb is missing part "${name}"`);
      this.part[name] = node;
      this.pose[name] = new THREE.Euler();
    }
    this.model.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });

    // beam saber blade: lives on the right forearm, shown only while swinging
    const blade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.05, 3.0, 8).translate(0, -1.5, 0),
      new THREE.MeshBasicMaterial({ color: skin.blade ?? new THREE.Color(0.35, 2.8, 1.6) }),
    );
    blade.position.set(0, -0.72, 0);
    blade.visible = false;
    this.part.forearm_R.add(blade);
    this.saberBlade = blade;

    // thruster flames on the backpack and calves
    const flameGeo = new THREE.ConeGeometry(0.13, 1, 8).translate(0, -0.5, 0);
    const flameMat = new THREE.MeshBasicMaterial({
      color: skin.flame ?? new THREE.Color(3.2, 1.5, 0.5),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mount = (parent: THREE.Object3D, x: number, y: number, z: number, tilt: number) => {
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(x, y, z);
      f.rotation.x = tilt;
      f.scale.setScalar(0.001);
      parent.add(f);
      this.flames.push(f);
    };
    mount(this.part.backpack, 0.2, -0.54, -0.22, -0.5);
    mount(this.part.backpack, -0.2, -0.54, -0.22, -0.5);
    mount(this.part.shin_L, 0, -0.64, -0.3, -0.25);
    mount(this.part.shin_R, 0, -0.64, -0.3, -0.25);
    skin.extras?.(this.part, mat);
    this.model.traverse((o) => {
      o.castShadow = true;
    });
  }

  /** Kick from firing: 1 = rifle shot, more for heavier weapons. */
  kick(amount: number): void {
    this.recoil = Math.min(1.6, this.recoil + amount);
  }

  /** Landing impact, 0..1. */
  land(amount: number): void {
    this.squatVel -= 7 * amount;
  }

  /** World position of the rifle muzzle. */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    return this.part.rifle.localToWorld(out.set(0, 0.02, 1.5));
  }

  /** World position of a thruster (for dash trails). */
  backpackWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.part.backpack.getWorldPosition(out);
  }

  update(dt: number, s: RigInput): void {
    const P = this.pose;
    for (const name of PARTS) P[name].set(0, 0, 0);
    const moving = Math.min(1, s.speed / 6);
    const stride = s.airborne ? 0 : moving;
    this.phase += dt * (3.2 + s.speed * 0.42) * (s.boosting ? 0.6 : 1) * stride;
    const sw = Math.sin(this.phase);
    const cw = Math.cos(this.phase);
    // boost walking is a glide: shorter strides, deeper lean
    const amp = (s.boosting ? 0.28 : 0.62) * stride;
    const f = s.forward;
    const r = s.right;

    // ---- legs ----
    for (const [tag, dir] of [['L', 1], ['R', -1]] as const) {
      const swing = sw * dir;
      const thigh = P[`thigh_${tag}`];
      const shin = P[`shin_${tag}`];
      const foot = P[`foot_${tag}`];
      thigh.x = -swing * amp * (f !== 0 ? Math.sign(f) : 0.25) - 0.08 * stride;
      thigh.z = -swing * amp * 0.45 * r + dir * 0.04;
      const lift = Math.max(0, cw * dir);
      shin.x = lift * amp * 1.5 + 0.1 * stride;
      foot.x = -lift * amp * 0.5;
    }

    // ---- arms ----
    P.shoulder_L.x = sw * amp * 0.55;
    P.shoulder_L.z = 0.1;
    P.forearm_L.x = -0.3 - Math.max(0, sw) * amp * 0.4;
    // right arm carries the rifle at the hip, levelled forward
    const aim = s.aiming ? 1 : 0;
    P.shoulder_R.x = -0.3 - aim * 0.25 - sw * amp * 0.15;
    P.shoulder_R.z = -0.08;
    P.forearm_R.x = -0.55 - aim * 0.2;

    // ---- body ----
    const leanF = (s.dashing ? 0.55 : s.boosting ? 0.34 : 0.1 * moving) * f + (s.thrusting ? 0.12 : 0);
    const leanR = (s.dashing ? 0.5 : s.boosting ? 0.3 : 0.08 * moving) * r;
    this.lean.x = damp(this.lean.x, leanF, 10, dt);
    this.lean.y = damp(this.lean.y, leanR, 10, dt);
    P.hips.x = this.lean.x;
    P.hips.z = -this.lean.y;
    P.torso.x = this.lean.x * 0.35;
    P.torso.y = sw * amp * 0.12;
    P.head.x = -this.lean.x * 0.7;

    if (s.dashing || (s.boosting && stride > 0)) {
      // legs trail behind while the thrusters do the work
      for (const tag of ['L', 'R'] as const) {
        P[`thigh_${tag}`].x += 0.35 * Math.abs(f) + 0.1;
        P[`shin_${tag}`].x += 0.5;
        P[`foot_${tag}`].x += 0.35;
      }
    }
    if (s.airborne) {
      const fall = THREE.MathUtils.clamp(-s.vy / 14, -0.4, 1);
      for (const [tag, dir] of [['L', 1], ['R', -1]] as const) {
        P[`thigh_${tag}`].x += -0.25 - dir * 0.12 + fall * 0.15;
        P[`shin_${tag}`].x += 0.55 - fall * 0.2;
        P[`foot_${tag}`].x += 0.5;
      }
      P.shoulder_L.z += 0.35;
    }

    // ---- landing squat (spring) ----
    this.squatVel += (-this.squat * 90 - this.squatVel * 11) * dt;
    this.squat += this.squatVel * dt;
    const sq = THREE.MathUtils.clamp(-this.squat, 0, 0.7);
    for (const tag of ['L', 'R'] as const) {
      P[`thigh_${tag}`].x -= sq * 1.1;
      P[`shin_${tag}`].x += sq * 2.0;
      P[`foot_${tag}`].x -= sq * 0.9;
    }
    P.torso.x += sq * 0.35;

    // ---- weapon poses ----
    this.recoil = damp(this.recoil, 0, 14, dt);
    P.shoulder_R.x += this.recoil * 0.2;
    P.forearm_R.x -= this.recoil * 0.12;
    P.torso.x -= this.recoil * 0.05;

    if (s.charge >= 0) {
      // braced two-handed stance while the mega-beam charges
      const c = ease(Math.min(1, s.charge * 3));
      P.shoulder_R.x = THREE.MathUtils.lerp(P.shoulder_R.x, -1.05, c);
      P.forearm_R.x = THREE.MathUtils.lerp(P.forearm_R.x, -0.35, c);
      P.shoulder_L.x = THREE.MathUtils.lerp(P.shoulder_L.x, -1.0, c);
      P.shoulder_L.y = -0.45 * c;
      P.forearm_L.x = -0.5 * c;
      P.torso.x += 0.08 * c;
      for (const [tag, dir] of [['L', 1], ['R', -1]] as const) {
        P[`thigh_${tag}`].z += dir * 0.16 * c;
        P[`thigh_${tag}`].x -= 0.22 * c;
        P[`shin_${tag}`].x += 0.4 * c;
        P[`foot_${tag}`].x -= 0.18 * c;
      }
    }
    if (s.shield) {
      P.shoulder_L.x = -1.15;
      P.shoulder_L.y = -0.75;
      P.forearm_L.x = -0.7;
      P.torso.y += 0.25;
    }

    const swinging = s.saber >= 0;
    this.saberBlade.visible = swinging;
    this.part.rifle.visible = !swinging;
    if (swinging) {
      const t = ease(s.saber);
      if (s.saberCombo === 2) {
        // overhead finisher
        P.shoulder_R.x = THREE.MathUtils.lerp(-2.9, -0.5, t);
        P.forearm_R.x = -0.25;
        P.torso.x += THREE.MathUtils.lerp(-0.25, 0.45, t);
      } else {
        const d = s.saberCombo === 0 ? 1 : -1;
        P.shoulder_R.x = -1.35;
        P.shoulder_R.y = THREE.MathUtils.lerp(-1.1 * d, 1.0 * d, t);
        P.forearm_R.x = -0.2;
        P.torso.y += THREE.MathUtils.lerp(-0.5 * d, 0.55 * d, t);
      }
      P.shoulder_L.z += 0.3;
    }
    // keep the rifle level whatever the arm is doing
    P.rifle.x = -(P.shoulder_R.x + P.forearm_R.x) - this.lean.x * 1.35;

    for (const name of PARTS) this.part[name].rotation.copy(P[name]);
    this.model.position.y = -sq * 0.42 + Math.abs(sw) * 0.05 * stride;

    // ---- thrusters ----
    const want = s.dashing ? 1.5 : s.thrusting ? 1.15 : s.boosting ? 0.8 : 0;
    this.flame = damp(this.flame, want, 14, dt);
    const flicker = 0.85 + Math.random() * 0.3;
    for (let i = 0; i < this.flames.length; i++) {
      const k = this.flame * flicker * (i < 2 ? 1 : 0.6);
      this.flames[i].scale.set(Math.max(0.001, k), Math.max(0.001, k * 1.6), Math.max(0.001, k));
    }
    void this.tmp;
  }
}
