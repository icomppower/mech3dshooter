// Game-feel feedback hub: impacts, damage numbers, camera shake, hit-stop and
// full-screen flashes all go through here so gameplay code stays unaware of
// how they are drawn.
import type * as THREE from 'three/webgpu';

export type ImpactKind = 'beam' | 'blast' | 'megabeam' | 'stomp';

export class Fx {
  /** Remaining hit-stop frames; the sim is frozen while > 0. */
  hitStopFrames = 0;
  /** Camera shake amount, decays over time. */
  trauma = 0;

  /** Something hit the ground or a ruin at `pos`. */
  impact(_pos: THREE.Vector3, _kind: ImpactKind, _size = 1): void {}

  damageNumber(_pos: THREE.Vector3, _amount: number, _weak = false): void {}

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  hitStop(frames: number): void {
    this.hitStopFrames = Math.max(this.hitStopFrames, frames);
  }

  flash(_strength: number, _seconds = 0.5): void {}

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
  }
}
