// Post-processing chain: scene → chromatic aberration (big hits) → bloom →
// ACES tonemap → colour-grade LUT → vignette. Rebuilt when the tier changes.
import * as THREE from 'three/webgpu';
import { float, length, mix, pass, renderOutput, screenUV, smoothstep, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { lut3D } from 'three/addons/tsl/display/Lut3DNode.js';
import { getGradeLut, LUT_SIZE } from './textures';
import type { Tier } from './quality';

export class PostFX {
  private pipeline: THREE.RenderPipeline;
  private scenePass: ReturnType<typeof pass>;
  private aberration = uniform(0);
  private kickLevel = 0;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false; // tonemap is placed mid-chain below
    this.scenePass = pass(scene, camera);
  }

  setScene(scene: THREE.Scene): void {
    this.scenePass.scene = scene;
  }

  configure(tier: Tier): void {
    const color = this.scenePass.getTextureNode('output');
    const centered = screenUV.sub(0.5);
    const edge = length(centered);

    let hdr: any = color; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (tier.chromatic) {
      // radial RGB split, zero at rest; kick() drives it on big impacts
      const offset = centered.mul(edge).mul(this.aberration);
      hdr = vec4(color.sample(screenUV.add(offset)).r, color.g, color.sample(screenUV.sub(offset)).b, 1);
    }
    if (tier.bloom) {
      const glow = bloom(color, 0.3, 0.6, 1.05);
      hdr = hdr.add(glow);
    }

    let out: any = renderOutput(hdr); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (tier.grade) out = lut3D(out, texture3D(getGradeLut()), LUT_SIZE, float(1));

    const vignette = mix(float(1), smoothstep(0.9, 0.3, edge), 0.42);
    out = vec4(vec3(out.rgb).mul(vignette), 1);

    this.pipeline.outputNode = out;
    this.pipeline.needsUpdate = true;
  }

  /** Chromatic-aberration impulse; `strength` ~1 for a bazooka blast. */
  kick(strength: number): void {
    this.kickLevel = Math.min(1.6, Math.max(this.kickLevel, strength));
  }

  update(dt: number): void {
    this.kickLevel *= Math.exp(-6 * dt);
    if (this.kickLevel < 0.002) this.kickLevel = 0;
    this.aberration.value = this.kickLevel * 0.035;
  }

  render(): void {
    this.pipeline.render();
  }
}
