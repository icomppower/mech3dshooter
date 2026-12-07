// The suits you can take out. Each is the same frame refitted: a skin (paint,
// proportions, bolt-ons) and a set of multipliers over the base numbers in
// CONST. applySuit() rewrites CONST from a pristine copy, so switching suits
// never compounds.
import * as THREE from 'three/webgpu';
import { CONST } from '../game/constants';
import type { SuitSkin } from './SuitRig';

export interface SuitDef {
  id: string;
  name: string;
  title: string;
  desc: string;
  skin: SuitSkin;
  /** Multipliers on the base suit (1 = unchanged), plus absolute dash charges. */
  tune: {
    hp: number; shield: number; speed: number; boost: number; dashCharges: number; dashRecharge: number;
    rifle: number; bazooka: number; saber: number; cooling: number;
  };
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

export const SUITS: SuitDef[] = [
  {
    id: 'kestrel',
    name: 'KESTREL',
    title: 'All-rounder',
    desc: 'Balanced frame. Three dashes, steady rifle.',
    skin: {},
    tune: { hp: 1, shield: 1, speed: 1, boost: 1, dashCharges: 3, dashRecharge: 1, rifle: 1, bazooka: 1, saber: 1, cooling: 1 },
  },
  {
    id: 'bastion',
    name: 'BASTION',
    title: 'Siege frame',
    desc: 'Heavy armor and twin shoulder cannons. Slow, two dashes, huge bazooka.',
    skin: {
      colors: { armor: 0x59663f, slate: 0x2e3326, accent: 0xe8a11c, frame: 0x161714 },
      sensorGlow: 0xffb030,
      build: [1.2, 0.97, 1.18],
      flame: new THREE.Color(3.4, 1.1, 0.3),
      blade: new THREE.Color(3.0, 1.6, 0.3),
      extras: (part, mat) => {
        for (const s of [-1, 1]) {
          const barrel = new THREE.Mesh(box(0.24, 0.24, 1.25), mat('frame'));
          barrel.position.set(s * 0.46, 1.08, 0.3);
          const muzzle = new THREE.Mesh(box(0.3, 0.3, 0.2), mat('accent'));
          muzzle.position.set(s * 0.46, 1.08, 0.95);
          const mount = new THREE.Mesh(box(0.34, 0.4, 0.5), mat('slate'));
          mount.position.set(s * 0.46, 0.92, -0.1);
          part.torso.add(barrel, muzzle, mount);
          const plate = new THREE.Mesh(box(0.66, 0.2, 0.74), mat('armor'));
          plate.position.set(s * 0.2, 0.36, 0);
          plate.rotation.z = s * -0.25;
          part[s > 0 ? 'shoulder_L' : 'shoulder_R'].add(plate);
          const guard = new THREE.Mesh(box(0.42, 0.5, 0.12), mat('armor'));
          guard.position.set(0, -0.3, 0.26);
          part[s > 0 ? 'shin_L' : 'shin_R'].add(guard);
        }
      },
    },
    tune: { hp: 1.5, shield: 1.5, speed: 0.82, boost: 0.9, dashCharges: 2, dashRecharge: 1.2, rifle: 1.1, bazooka: 1.6, saber: 0.9, cooling: 0.9 },
  },
  {
    id: 'wisp',
    name: 'WISP',
    title: 'Interceptor',
    desc: 'Paper armor, four fast dashes, a saber that bites. Do not get hit.',
    skin: {
      colors: { armor: 0x1c1b2b, slate: 0x3a2a5e, accent: 0xff2fa0, frame: 0x0b0b12 },
      sensorGlow: 0xff40c0,
      build: [0.9, 1.04, 0.9],
      flame: new THREE.Color(2.6, 0.5, 3.2),
      blade: new THREE.Color(3.2, 0.4, 2.2),
      extras: (part, mat) => {
        for (const s of [-1, 1]) {
          for (const [len, up, tilt] of [[1.7, 0.6, 0.55], [1.2, 0.15, 1.05]] as const) {
            const fin = new THREE.Mesh(box(0.05, len, 0.42), mat('accent'));
            fin.geometry.translate(0, len / 2, 0);
            fin.position.set(s * 0.36, up, -0.5);
            fin.rotation.set(-0.5, 0, -s * tilt);
            part.backpack.add(fin);
          }
        }
        const crest = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.7, 4), mat('accent'));
        crest.position.set(0, 0.62, 0.12);
        crest.rotation.x = -0.5;
        part.head.add(crest);
      },
    },
    tune: { hp: 0.68, shield: 0.8, speed: 1.22, boost: 1.25, dashCharges: 4, dashRecharge: 0.72, rifle: 0.9, bazooka: 0.85, saber: 1.6, cooling: 1.25 },
  },
];

/** The rival's paint job (boss ECLIPSE wears the player's frame). */
export const ECLIPSE_SKIN: SuitSkin = {
  colors: { armor: 0x0d0d10, slate: 0x4a0a14, accent: 0xd0102a, frame: 0x050506 },
  sensorGlow: 0xff1020,
  flame: new THREE.Color(3.4, 0.3, 0.3),
  blade: new THREE.Color(3.6, 0.25, 0.3),
  extras: (part, mat) => {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 1.0, 4), mat('accent'));
    horn.position.set(0, 0.7, 0.18);
    horn.rotation.x = 0.35;
    part.head.add(horn);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const len = 2.0 - i * 0.6;
        const blade = new THREE.Mesh(box(0.06, len, 0.36), mat('slate'));
        blade.geometry.translate(0, -len / 2, 0);
        blade.position.set(s * (0.3 + i * 0.22), 0.3, -0.5);
        blade.rotation.set(0.45 + i * 0.2, 0, s * (0.25 + i * 0.3));
        part.backpack.add(blade);
      }
    }
  },
};

type Base = { player: typeof CONST.player; weapons: typeof CONST.weapons; heat: typeof CONST.heat };
let base: Base | null = null;

export function applySuit(id: string): SuitDef {
  const def = SUITS.find((s) => s.id === id) ?? SUITS[0];
  if (!base) base = structuredClone({ player: CONST.player, weapons: CONST.weapons, heat: CONST.heat });
  const b = structuredClone(base);
  const T = def.tune;
  Object.assign(CONST.player, b.player);
  Object.assign(CONST.heat, b.heat);
  CONST.weapons.rifle = b.weapons.rifle;
  CONST.weapons.bazooka = b.weapons.bazooka;
  CONST.weapons.saber = b.weapons.saber;
  CONST.player.hp *= T.hp;
  CONST.player.shield *= T.shield;
  CONST.player.speed *= T.speed;
  CONST.player.boostMax *= T.boost;
  CONST.player.dashCharges = T.dashCharges;
  CONST.player.dashRecharge *= T.dashRecharge;
  CONST.weapons.rifle.damage *= T.rifle;
  CONST.weapons.bazooka.damage *= T.bazooka;
  CONST.weapons.saber.damage *= T.saber;
  CONST.heat.coolRate *= T.cooling;
  return def;
}
