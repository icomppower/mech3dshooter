import * as THREE from 'three';

const CAM_DIST = 9.5;
const CAM_TARGET_HEIGHT = 2.4;

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  camYaw = 0;
  camPitch = 0.3;

  private camPos = new THREE.Vector3(0, 6, CAM_DIST);
  private lookPoint = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 600);
    this.scene = new THREE.Scene();
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  newScene(): THREE.Scene {
    this.scene = new THREE.Scene();
    this.camYaw = 0;
    this.camPitch = 0.3;
    this.camPos.set(0, 6, CAM_DIST);
    return this.scene;
  }

  /** Chase camera with lag; soft-lock framing keeps player and target in view. */
  updateCamera(playerPos: THREE.Vector3, lockPos: THREE.Vector3 | null, dx: number, dy: number, dt: number): void {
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
    ).multiplyScalar(CAM_DIST);

    const desired = playerPos.clone().add(offset).add(new THREE.Vector3(0, CAM_TARGET_HEIGHT * 0.5, 0));
    // slight lag for weight feel
    this.camPos.lerp(desired, 1 - Math.exp(-9 * dt));
    this.camera.position.copy(this.camPos);

    this.lookPoint.copy(playerPos).add(new THREE.Vector3(0, CAM_TARGET_HEIGHT, 0));
    if (lockPos) {
      // bias the look point toward the target to frame both suits
      this.lookPoint.lerp(lockPos, 0.28);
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

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
