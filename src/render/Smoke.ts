// Smoke columns over wrecked ruins and deep burns. A fixed pool of emitters
// feeds one instanced sprite draw; particle motion is computed in the shader.
import * as THREE from 'three/webgpu';
import {
  cameraPosition, dot, float, fract, hash, instanceIndex, length, max, mix, normalize, pow, sin, smoothstep, uniformArray, uv, varying, vec2, vec3,
} from 'three/tsl';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const EMITTERS = 14;
const PER_EMITTER = 26;

export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  /** Active columns. */
  count = 0;
  private slots: THREE.Vector4[] = []; // xyz = base, w = start time (<0: off)
  private next = 0;

  constructor(private time: N, sunDir: THREE.Vector3, wind: THREE.Vector3) {
    for (let i = 0; i < EMITTERS; i++) this.slots.push(new THREE.Vector4(0, -1000, 0, -1));
    const slots = uniformArray(this.slots);

    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const emitter: N = slots.element(instanceIndex.mod(EMITTERS));
    const s1 = hash(instanceIndex.add(31));
    const s2 = hash(instanceIndex.add(977));
    const life = float(7).add(s2.mul(3));
    const on = smoothstep(0, 1.5, this.time.sub(emitter.w)).mul(emitter.w.greaterThan(0).select(1, 0));
    // each particle loops: born at the base, rises and drifts downwind
    const t = fract(this.time.div(life).add(s1));
    const rise = t.mul(life).mul(float(3.2).add(s2.mul(1.6)));
    const sway = vec3(sin(s1.mul(40).add(this.time.mul(0.6))), 0, sin(s2.mul(31).add(this.time.mul(0.5)))).mul(t.mul(3.2));
    const pos = vec3(emitter.x, emitter.y, emitter.z)
      .add(vec3(wind.x, 0, wind.z).mul(rise.mul(0.55)))
      .add(vec3(0, rise, 0))
      .add(sway)
      .add(vec3(s1.sub(0.5), 0, s2.sub(0.5)).mul(2.4));
    mat.positionNode = pos;
    mat.scaleNode = vec2(1, 1).mul(float(3.5).add(t.mul(11))).mul(on.mul(0.6).add(0.4));

    const view = normalize(pos.sub(cameraPosition));
    const lit = varying(pow(max(dot(view, vec3(sunDir.x, sunDir.y, sunDir.z)), 0), 2));
    const fade = varying(smoothstep(0, 0.12, t).mul(smoothstep(1, 0.45, t)).mul(on));
    const soft = smoothstep(1, 0.1, length(uv().sub(0.5)).mul(2));
    // dark at the base, greyer as it thins; rim-lit orange toward the sun
    mat.colorNode = mix(vec3(0.05, 0.045, 0.05), vec3(0.3, 0.26, 0.26), varying(t)).add(vec3(0.9, 0.4, 0.16).mul(lit).mul(0.55));
    mat.opacityNode = soft.mul(fade).mul(0.5);

    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, EMITTERS * PER_EMITTER);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** Start a column at `pos`; the oldest column is replaced when all are in use. */
  add(pos: THREE.Vector3): void {
    // do not stack columns on top of each other
    for (const s of this.slots) {
      if (s.w > 0 && Math.hypot(s.x - pos.x, s.z - pos.z) < 9) return;
    }
    this.slots[this.next].set(pos.x, pos.y, pos.z, Math.max(0.001, this.time.value));
    this.next = (this.next + 1) % EMITTERS;
    this.count = Math.min(EMITTERS, this.count + 1);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
