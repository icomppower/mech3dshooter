// Persistent ground damage: scorch marks and glowing beam trenches that stay
// for the whole fight. One instanced draw call; the oldest mark is recycled
// once the pool is full.
import * as THREE from 'three/webgpu';
import { attribute, float, length, max, mix, smoothstep, texture, uv, varying, vec2, vec3 } from 'three/tsl';
import { getNoiseTexture } from './textures';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const CAPACITY = 1400;

export class Decals {
  readonly mesh: THREE.InstancedMesh;
  /** Marks laid down so far this fight (not capped by the pool size). */
  total = 0;
  private data: THREE.InstancedBufferAttribute; // birth time, glow seconds, seed, darkness
  private next = 0;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private time: N, private groundHeight: (x: number, z: number) => number) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aMark', this.data);

    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -4;
    mat.polygonOffsetUnits = -4;
    const mark: N = varying(attribute('aMark', 'vec4'));
    const age = max(this.time.sub(mark.x), 0);
    const p = uv().sub(0.5).mul(2);
    const r = length(p);
    // ragged edge so overlapping marks read as one burn, not stamped discs
    const rag = texture(getNoiseTexture(), uv().mul(0.6).add(vec2(mark.z, mark.z.mul(1.7)))).r;
    const shape = smoothstep(1, 0.25, r.add(rag.sub(0.5).mul(0.7)));
    // embers: hot core that cools from white-orange to a dull red, then out
    const heat = float(1).sub(smoothstep(0, 1, age.div(max(mark.y, 0.01))));
    const ember = smoothstep(0.75, 0.0, r.add(rag.mul(0.4))).mul(heat);
    const glow = mix(vec3(1.6, 0.25, 0.05), vec3(7, 3.2, 1.1), heat.mul(heat)).mul(ember);
    mat.colorNode = vec3(0.035, 0.03, 0.03).add(glow);
    mat.opacityNode = shape.mul(mark.w);

    this.mesh = new THREE.InstancedMesh(geo, mat, CAPACITY);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Burn a mark on the ground. `glow` = seconds the embers stay lit. */
  add(x: number, z: number, size: number, glow: number, darkness = 0.85): void {
    const i = this.next;
    this.next = (this.next + 1) % CAPACITY;
    this.total += 1;
    const g = this.groundHeight;
    const y = g(x, z);
    // lie along the slope
    const n = new THREE.Vector3(g(x - 1, z) - g(x + 1, z), 2, g(x, z - 1) - g(x, z + 1)).normalize();
    this.q.setFromUnitVectors(this.up, n);
    const spin = new THREE.Quaternion().setFromAxisAngle(this.up, Math.random() * Math.PI * 2);
    this.m4.compose(new THREE.Vector3(x, y + 0.06, z), this.q.multiply(spin), new THREE.Vector3(size, 1, size));
    this.mesh.setMatrixAt(i, this.m4);
    this.data.setXYZW(i, this.time.value, glow, Math.random(), darkness);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.data.needsUpdate = true;
    this.mesh.count = Math.min(CAPACITY, Math.max(this.mesh.count, i + 1));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
