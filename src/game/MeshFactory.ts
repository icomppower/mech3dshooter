// Every mobile suit, projectile and effect mesh is assembled here from
// Three.js primitives — no external model or texture files.
import * as THREE from 'three/webgpu';
import { EnemyKind, type EnemyKindId } from '../components';

const matCache = new Map<number, THREE.MeshStandardMaterial>();
function mat(color: number): THREE.MeshStandardMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.3 });
    matCache.set(color, m);
  }
  return m;
}

function add(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat(color));
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const Cyl = (rt: number, rb: number, h: number, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
const Sph = (r: number, seg = 12) => new THREE.SphereGeometry(r, seg, seg);
const ConeG = (r: number, h: number, seg = 10) => new THREE.ConeGeometry(r, h, seg);

// Mesh group origins are at the suit's vertical center; suits are ~3.6u tall
// to match a capsule collider of halfHeight 1.0 / radius 0.8.

export function createGundam(): THREE.Group {
  const WHITE = 0xe9e9ee;
  const BLUE = 0x2b4fa3;
  const RED = 0xc2342e;
  const YELLOW = 0xf5c542;
  const GREY = 0x55585f;
  const g = new THREE.Group();

  // torso + abdomen + hips
  add(g, B(1.05, 0.85, 0.65), BLUE, 0, 0.4, 0);
  add(g, B(0.5, 0.32, 0.5), RED, 0, -0.12, 0);
  add(g, B(0.85, 0.42, 0.55), WHITE, 0, -0.45, 0);
  add(g, B(0.3, 0.22, 0.12), YELLOW, -0.28, 0.62, 0.34); // chest vents
  add(g, B(0.3, 0.22, 0.12), YELLOW, 0.28, 0.62, 0.34);
  add(g, B(0.16, 0.16, 0.1), RED, 0, 0.18, 0.34); // cockpit hatch

  // head with yellow camera eyes, red chin, yellow V-fin
  add(g, B(0.38, 0.34, 0.4), WHITE, 0, 1.05, 0);
  add(g, Sph(0.055, 8), YELLOW, -0.09, 1.07, 0.2);
  add(g, Sph(0.055, 8), YELLOW, 0.09, 1.07, 0.2);
  add(g, B(0.12, 0.1, 0.1), RED, 0, 0.92, 0.18);
  add(g, B(0.3, 0.05, 0.05), YELLOW, -0.14, 1.24, 0.16, 0, 0, 0.5);
  add(g, B(0.3, 0.05, 0.05), YELLOW, 0.14, 1.24, 0.16, 0, 0, -0.5);

  for (const s of [-1, 1]) {
    // shoulders, arms, legs, feet
    add(g, B(0.55, 0.38, 0.58), WHITE, s * 0.78, 0.68, 0);
    add(g, Cyl(0.16, 0.16, 0.95), WHITE, s * 0.82, 0.0, 0);
    add(g, B(0.26, 0.26, 0.26), GREY, s * 0.82, -0.5, 0); // hands
    add(g, Cyl(0.22, 0.26, 1.25), WHITE, s * 0.32, -1.15, 0);
    add(g, B(0.42, 0.2, 0.68), RED, s * 0.32, -1.72, 0.08);
    add(g, B(0.3, 0.35, 0.3), YELLOW, s * 0.62, -0.55, 0); // side skirts
  }

  // backpack with twin thruster cones
  add(g, B(0.6, 0.6, 0.3), GREY, 0, 0.5, -0.45);
  add(g, ConeG(0.12, 0.3), GREY, -0.18, 0.12, -0.5, Math.PI);
  add(g, ConeG(0.12, 0.3), GREY, 0.18, 0.12, -0.5, Math.PI);
  // beam sabers stowed on backpack
  add(g, Cyl(0.05, 0.05, 0.45), WHITE, -0.3, 0.92, -0.45, 0, 0, 0.3);
  add(g, Cyl(0.05, 0.05, 0.45), WHITE, 0.3, 0.92, -0.45, 0, 0, -0.3);

  // beam rifle in right hand, shield on left arm
  add(g, B(0.14, 0.18, 1.15), GREY, 0.82, -0.45, 0.45);
  add(g, B(0.1, 0.3, 0.18), GREY, 0.82, -0.25, 0.15);
  const shield = add(g, B(0.72, 1.35, 0.08), RED, -1.05, -0.1, 0.12);
  add(shield, B(0.4, 0.5, 0.04), YELLOW, 0, 0.3, 0.05); // shield cross base
  add(shield, B(0.14, 0.9, 0.04), WHITE, 0, 0, 0.06);
  add(shield, B(0.5, 0.14, 0.04), WHITE, 0, 0.2, 0.06);
  return g;
}

function createZaku(light = 0x55683f, dark = 0x3c4d2e, scale = 1): THREE.Group {
  const g = new THREE.Group();
  // bulky torso, power cables, skirt
  add(g, B(1.15, 0.9, 0.8), light, 0, 0.35, 0);
  add(g, B(0.9, 0.5, 0.6), dark, 0, -0.35, 0);
  add(g, Cyl(0.07, 0.07, 0.5), 0x222222, 0, 0.05, 0.42, 1.2); // chest cable
  // dome head with red mono-eye
  add(g, Sph(0.3, 14), light, 0, 1.0, 0).scale.set(1, 0.8, 1);
  add(g, B(0.62, 0.14, 0.5), dark, 0, 0.95, 0);
  add(g, Sph(0.08, 8), 0xff2020, 0, 0.95, 0.27);
  add(g, Cyl(0.06, 0.06, 0.5), 0x222222, 0, 1.0, -0.1, 1.35); // head pipe
  for (const s of [-1, 1]) {
    add(g, Cyl(0.18, 0.2, 0.95), light, s * 0.85, 0.0, 0);
    add(g, B(0.28, 0.28, 0.28), dark, s * 0.85, -0.52, 0);
    add(g, Cyl(0.24, 0.3, 1.2), light, s * 0.34, -1.12, 0);
    add(g, B(0.46, 0.22, 0.7), dark, s * 0.34, -1.7, 0.08);
  }
  // left spiked shoulder, right shoulder shield
  add(g, Sph(0.32, 10), dark, -0.8, 0.72, 0);
  add(g, ConeG(0.07, 0.3, 6), 0x9aa0a0, -0.95, 0.95, 0, 0, 0, 0.7);
  add(g, ConeG(0.07, 0.3, 6), 0x9aa0a0, -0.78, 1.0, 0);
  add(g, B(0.18, 0.75, 0.6), light, 0.95, 0.72, 0);
  // bazooka over right hand
  add(g, Cyl(0.15, 0.17, 1.5), 0x3a3a3a, 0.85, -0.4, 0.45, Math.PI / 2);
  g.scale.setScalar(scale);
  return g;
}

function createDom(): THREE.Group {
  const PURPLE = 0x4a3658;
  const DARK = 0x2e2238;
  const g = new THREE.Group();
  // wide torso over a flattened hoverskirt — no visible legs
  add(g, B(1.3, 0.9, 0.9), PURPLE, 0, 0.35, 0);
  add(g, B(0.5, 0.2, 0.2), 0xd8d8d8, 0, 0.55, 0.46); // chest scatter beam
  add(g, Cyl(0.7, 1.15, 1.0, 14), DARK, 0, -0.7, 0);
  add(g, Cyl(1.15, 1.2, 0.35, 14), 0x1f1828, 0, -1.35, 0);
  // dome head, mono-eye
  add(g, Sph(0.34, 14), PURPLE, 0, 1.0, 0).scale.set(1, 0.7, 1);
  add(g, B(0.5, 0.12, 0.45), DARK, 0, 0.98, 0.05);
  add(g, Sph(0.08, 8), 0xff2020, 0, 0.98, 0.3);
  for (const s of [-1, 1]) {
    add(g, B(0.55, 0.45, 0.6), DARK, s * 0.88, 0.62, 0);
    add(g, Cyl(0.19, 0.21, 0.9), PURPLE, s * 0.92, -0.05, 0);
    add(g, B(0.28, 0.28, 0.28), DARK, s * 0.92, -0.55, 0);
  }
  // heat hawk (orange axe) in right hand
  add(g, Cyl(0.04, 0.04, 0.6), 0x6a5a3a, 0.92, -0.62, 0.2, 0.5);
  add(g, B(0.06, 0.3, 0.35), 0xff8a30, 0.92, -0.75, 0.45);
  // rear thrusters
  add(g, ConeG(0.16, 0.35), 0x222222, -0.3, -0.2, -0.55, Math.PI / 2 + 0.4);
  add(g, ConeG(0.16, 0.35), 0x222222, 0.3, -0.2, -0.55, Math.PI / 2 + 0.4);
  return g;
}

function createGelgoog(): THREE.Group {
  const GREY = 0x9a9aa3;
  const RED = 0x8a3038;
  const g = new THREE.Group();
  add(g, B(1.05, 0.85, 0.7), GREY, 0, 0.38, 0);
  add(g, B(0.6, 0.35, 0.55), RED, 0, -0.18, 0);
  add(g, Cyl(0.55, 0.8, 0.7, 12), RED, 0, -0.62, 0); // flared skirt
  // head with mono-eye visor and crest fin
  add(g, B(0.36, 0.32, 0.42), GREY, 0, 1.02, 0);
  add(g, B(0.38, 0.1, 0.3), 0x222228, 0, 1.0, 0.12);
  add(g, Sph(0.06, 8), 0xff2020, 0, 1.0, 0.26);
  add(g, B(0.05, 0.3, 0.4), RED, 0, 1.28, 0, 0.25);
  for (const s of [-1, 1]) {
    add(g, B(0.5, 0.4, 0.55), RED, s * 0.75, 0.66, 0);
    add(g, Cyl(0.15, 0.17, 0.9), GREY, s * 0.8, 0.0, 0);
    add(g, B(0.26, 0.26, 0.26), 0x44444c, s * 0.8, -0.5, 0);
    add(g, Cyl(0.21, 0.24, 1.15), GREY, s * 0.32, -1.18, 0);
    add(g, B(0.44, 0.2, 0.66), 0x44444c, s * 0.32, -1.72, 0.06);
  }
  // long beam rifle
  add(g, B(0.12, 0.16, 1.5), 0x33333a, 0.8, -0.42, 0.5);
  add(g, Cyl(0.05, 0.05, 0.4), 0x33333a, 0.8, -0.42, 1.3, Math.PI / 2);
  return g;
}

function createCharZaku(): THREE.Group {
  const g = createZaku(0xa83232, 0x701f1f, 1.15);
  // commander horn
  add(g, ConeG(0.05, 0.4, 8), 0xf5c542, 0, 1.35, 0.1, 0.35);
  return g;
}

/** TYPHON's escort drone: a dark wedge with a red eye. */
function createHunterDrone(): THREE.Group {
  const g = new THREE.Group();
  add(g, B(1.5, 0.5, 2.0), 0x2a2c33);
  add(g, B(2.8, 0.14, 0.9), 0x3d3a34, 0, 0.1, -0.3);
  add(g, B(0.2, 0.9, 0.9), 0x3d3a34, 0, 0.3, -0.6);
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a18).multiplyScalar(4) }),
  );
  eye.position.set(0, -0.05, 1.05);
  g.add(eye);
  return g;
}

export function createEnemyMesh(kind: EnemyKindId): THREE.Group {
  switch (kind) {
    case EnemyKind.Zaku:
      return createZaku();
    case EnemyKind.Dom:
      return createDom();
    case EnemyKind.Gelgoog:
      return createGelgoog();
    case EnemyKind.Char:
      return createCharZaku();
    case EnemyKind.Drone:
      return createHunterDrone();
  }
}

// ---------- projectile / VFX meshes ----------

const GLOW = 3.5;

const beamGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6);
beamGeo.rotateX(Math.PI / 2); // align along +Z so quaternion-from-direction works

export function createBeamMesh(color = 0xffe34d): THREE.Mesh {
  const m = new THREE.MeshBasicMaterial({ color });
  m.color.multiplyScalar(GLOW); // HDR so the bloom pass picks it up
  return new THREE.Mesh(beamGeo, m);
}

export function createShellMesh(): THREE.Group {
  const g = new THREE.Group();
  add(g, Sph(0.2, 8), 0x8a8a90);
  const flame = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 6, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff9a30).multiplyScalar(GLOW) }),
  );
  flame.position.z = -0.3;
  g.add(flame);
  return g;
}

export function createSaberArcMesh(): THREE.Mesh {
  const geo = new THREE.TorusGeometry(2.4, 0.1, 6, 20, Math.PI * 0.85);
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x55ff88).multiplyScalar(GLOW),
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, m);
}

export function createExplosionMesh(): THREE.Mesh {
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff7a20).multiplyScalar(GLOW),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(1, 12, 12), m);
}

const ghostMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
});

export function makeGhost(src: THREE.Object3D): THREE.Object3D {
  const clone = src.clone(true);
  clone.traverse((o) => {
    if (o instanceof THREE.Mesh) o.material = ghostMat.clone();
  });
  return clone;
}

/** Player remote drone: a small finned pod with a glowing eye. */
export function createDroneMesh(): THREE.Group {
  const g = new THREE.Group();
  add(g, B(0.3, 0.22, 0.7), 0xd8d4c8);
  add(g, B(0.7, 0.04, 0.3), 0x2a3848, 0, 0, -0.12);
  add(g, B(0.04, 0.5, 0.3), 0x2a3848, 0, 0, -0.12);
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x66ffe0).multiplyScalar(GLOW) }),
  );
  eye.position.z = 0.36;
  g.add(eye);
  return g;
}
