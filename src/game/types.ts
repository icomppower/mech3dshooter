import type { IWorld } from 'bitecs';
import type { World as PhysWorld, RigidBody } from '@dimforge/rapier3d-compat';
import type * as THREE from 'three/webgpu';
import type { SceneManager } from './SceneManager';
import type { Input } from '../systems/input';
import type { HUD } from '../ui/HUD';
import type { SFX } from '../audio/sfx';
import type { Vfx } from '../systems/render';
import type { ArenaInfo } from '../arena/DesertArena';
import type { Quality } from '../render/quality';

export type GameState =
  | 'title'
  | 'playing'
  | 'cleared'
  | 'upgrade'
  | 'paused'
  | 'gameover'
  | 'victory';

export type WeaponId = 'rifle' | 'bazooka';

export interface Upgrades {
  rifleDmg: number;
  speed: number;
  boostMax: number;
  lockRange: number;
  burst: boolean;
}

export interface PlayerState {
  eid: number;
  heat: number;
  overheat: number; // >0 = weapons locked, counting down
  venting: number; // >0 = vent in progress, counting down
  ventCooldown: number;
  boost: number;
  dashTime: number;
  dashX: number;
  dashZ: number;
  iframes: number;
  weapon: WeaponId;
  fireCooldown: number;
  charge: number; // bazooka charge progress, -1 = idle
  burstShots: number;
  burstTimer: number;
  saber: number; // swing timer, 0 = idle
  saberHit: boolean;
  lock: number; // locked enemy eid, -1 = none
  shield: number;
  shieldDelay: number;
  afterimageTimer: number;
}

export interface Game {
  world: IWorld;
  phys: PhysWorld;
  scene: SceneManager;
  input: Input;
  hud: HUD;
  sfx: SFX;
  vfx: Vfx;
  meshes: Map<number, THREE.Object3D>;
  bodies: Map<number, RigidBody>;
  player: PlayerState;
  upgrades: Upgrades;
  taken: Set<string>;
  state: GameState;
  wave: number;
  kills: number;
  score: number;
  elapsed: number;
  clearTimer: number;
  arena: ArenaInfo | null;
  quality: Quality;
}
