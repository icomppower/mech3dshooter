import * as THREE from 'three/webgpu';
import { PostFX } from '../render/PostFX';
import type { Tier } from '../render/quality';

const CAM_DIST = 9.5;
const CAM_TARGET_HEIGHT = 2.4;

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class SceneManager {
  readonly renderer: THREE.WebGPURenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly postfx: PostFX;
  scene: THREE.Scene;
  camYaw = 0;
  camPitch = 0.3;
  /** Terrain height lookup so the chase camera never dips under a dune. */
  groundHeight: ((x: number, z: number) => number) | null = null;
  /** When set (debug / trailer use), the chase camera is not applied. */
  freeCamera = false;
  /** 0..1 camera shake for this frame (set by the game loop). */
  shake = 0;

  private camPos = new THREE.Vector3(0, 6, CAM_DIST);
  private zoom = 1;
  private lookPoint = new THREE.Vector3();

  /** WebGPURenderer needs an async init; it falls back to WebGL2 by itself. */
  static async create(container: HTMLElement): Promise<SceneManager> {
    const forceWebGL = new URLSearchParams(location.search).has('webgl');
    const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
    await renderer.init();
    return new SceneManager(container, renderer);
  }

  /** True on the WebGPU backend, false on the WebGL2 fallback. */
  get isWebGPU(): boolean {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  }

  private constructor(container: HTMLElement, renderer: THREE.WebGPURenderer) {
    this.renderer = renderer;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 4000);
    this.scene = new THREE.Scene();
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  /** Apply a quality tier: resolution scale, shadows and the post chain. */
  applyQuality(tier: Tier): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.maxDpr) * tier.pixelScale);
    this.renderer.shadowMap.enabled = tier.shadowMap > 0;
    this.postfx.configure(tier);
  }

  get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  newScene(): THREE.Scene {
    this.scene = new THREE.Scene();
    this.postfx.setScene(this.scene);
    this.camYaw = 0;
    this.camPitch = 0.3;
    this.camPos.set(0, 6, CAM_DIST);
    return this.scene;
  }

  /** Put the camera straight behind the player (start of a run). */
  snapCamera(playerPos: THREE.Vector3): void {
    const cp = Math.cos(this.camPitch);
    this.camPos
      .set(Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), Math.cos(this.camYaw) * cp)
      .multiplyScalar(CAM_DIST)
      .add(playerPos);
    this.camPos.y += CAM_TARGET_HEIGHT * 0.5;
  }

  /** Chase camera with lag; soft-lock framing keeps player and target in view. */
  updateCamera(playerPos: THREE.Vector3, lockPos: THREE.Vector3 | null, dx: number, dy: number, dt: number, zoom = 1): void {
    this.zoom += (zoom - this.zoom) * (1 - Math.exp(-2.5 * dt));
    this.camYaw -= dx * 0.0032;
    this.camPitch = Math.max(-0.15, Math.min(1.1, this.camPitch + dy * 0.0028));

    if (lockPos) {
      // pivot behind the player, opposite the target
      const desiredYaw = Math.atan2(playerPos.x - lockPos.x, playerPos.z - lockPos.z);
      this.camYaw = lerpAngle(this.camYaw, desiredYaw, 1 - Math.exp(-4.5 * dt));
      this.camPitch += (0.3 - this.camPitch) * (1 - Math.exp(-2.5 * dt));
    }

    const cp = Math.cos(this.camPitch);
    const offset = new THREE.Vector3(
      Math.sin(this.camYaw) * cp,
      Math.sin(this.camPitch),
      Math.cos(this.camYaw) * cp,
    ).multiplyScalar(CAM_DIST * this.zoom);

    const desired = playerPos.clone().add(offset).add(new THREE.Vector3(0, CAM_TARGET_HEIGHT * 0.5, 0));
    // slight lag for weight feel
    this.camPos.lerp(desired, 1 - Math.exp(-9 * dt));
    if (this.groundHeight) {
      this.camPos.y = Math.max(this.camPos.y, this.groundHeight(this.camPos.x, this.camPos.z) + 1.2);
    }
    if (this.freeCamera) return;
    this.camera.position.copy(this.camPos);

    this.lookPoint.copy(playerPos).add(new THREE.Vector3(0, CAM_TARGET_HEIGHT, 0));
    if (lockPos) {
      // bias the look point toward the target to keep it in frame; big,
      // distant targets (a boss) pull harder than a suit at arm's length
      const d = this.lookPoint.distanceTo(lockPos);
      this.lookPoint.lerp(lockPos, Math.min(0.5, 0.28 + d * 0.002));
    }
    if (this.shake > 0) {
      const k = this.shake * this.shake * 0.9;
      this.camera.position.x += (Math.random() - 0.5) * k;
      this.camera.position.y += (Math.random() - 0.5) * k;
      this.camera.position.z += (Math.random() - 0.5) * k;
    }
    this.camera.lookAt(this.lookPoint);
  }

  /** Forward direction the camera is facing (for free-aim shots). */
  aimDirection(): THREE.Vector3 {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return dir;
  }

  worldToScreen(p: THREE.Vector3): { x: number; y: number; behind: boolean } {
    const v = p.clone().project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
      behind: v.z > 1,
    };
  }

  render(dt: number): void {
    this.postfx.update(dt);
    this.postfx.render();
  }
}
