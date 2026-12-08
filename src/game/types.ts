import type { IWorld } from 'bitecs';
import type { World as PhysWorld, RigidBody } from '@dimforge/rapier3d-compat';
import type * as THREE from 'three/webgpu';
import type { SceneManager } from './SceneManager';
import type { Input } from '../systems/input';
import type { Bindings, SpecialId } from '../systems/bindings';
import type { HUD } from '../ui/HUD';
import type { SFX } from '../audio/sfx';
import type { Music } from '../audio/music';
import type { Vfx } from '../systems/render';
import type { ArenaInfo } from '../arena/DesertArena';
import type { Quality } from '../render/quality';
import type { Fx } from '../render/Fx';
import type { SuitRig } from '../player/SuitRig';
import type { DamageTypeId } from '../components';
import type { Horde } from '../campaign/Horde';
import type { Campaign } from '../campaign/Campaign';

export type GameState =
  | 'title'
  | 'hangar'
  | 'playing'
  | 'cleared'
  | 'upgrade'
  | 'paused'
  | 'loadout'
  | 'result'
  | 'stage'
  | 'gameover'
  | 'victory';

export type Mode = 'boss' | 'training' | 'campaign';
export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface Difficulty {
  id: DifficultyId;
  /** Multiplier on damage the boss deals. */
  bossDamage: number;
  /** Multiplier on damage the player deals. */
  playerDamage: number;
  /** Multiplier on telegraph (warning) durations. */
  telegraph: number;
}

/** What the rest of the game needs from a boss. */
export interface BossLike {
  readonly name: string;
  readonly hp: number;
  readonly hpMax: number;
  readonly phase: number;
  readonly dead: boolean;
  /** True if `eid` is one of this boss's hittable parts. */
  owns(eid: number): boolean;
  /** Apply damage to a part; returns what was actually dealt. */
  damagePart(eid: number, dmg: number, kind: DamageTypeId, pos: THREE.Vector3): number;
  /** HUD name of a part, e.g. "CORE". */
  label(eid: number): string;
  /** Ordered lock-on targets (weak points first). */
  lockTargets(): number[];
  update(dt: number): void;
  dispose(): void;
  debug(): Record<string, unknown>;
}

export interface Upgrades {
  rifleDmg: number;
  speed: number;
  boostMax: number;
  lockRange: number;
  burst: boolean;
  bazookaDmg: number;
  saberDmg: number;
  saberRange: number;
  splash: number;
  /** Multiplier on all damage the player deals (timed power-up). */
  power: number;
  /** Multiplier on damage the player takes (armor plates). */
  armor: number;
}

export interface PlayerState {
  eid: number;
  heat: number;
  overheat: number; // >0 = weapons locked, counting down
  venting: number; // >0 = vent in progress, counting down
  ventCooldown: number;
  boost: number;
  boostDelay: number; // time until the gauge starts to refill
  dashCharges: number; // fractional: recharges continuously
  dashTime: number;
  dashX: number;
  dashZ: number;
  dashHeld: number; // how long the dash key has been held (boost-jump)
  thrusting: boolean;
  grounded: boolean;
  vy: number;
  iframes: number;
  fireCooldown: number;
  bazookaCooldown: number;
  burstShots: number;
  burstTimer: number;
  saber: number; // swing timer, <=0 = idle
  saberHit: boolean;
  saberCombo: number; // 0..2
  saberIdle: number; // time since the last swing ended
  megaCharge: number; // -1 = idle
  megaSlot: number; // slot index the charge was started from
  cooldowns: Record<SpecialId, number>;
  dronesTime: number;
  shieldUp: number;
  shieldPerfect: number;
  ult: number; // 0..100
  overload: number; // seconds left
  lock: number; // locked target eid, -1 = none
  shield: number;
  shieldDelay: number;
  afterimageTimer: number;
  damageTaken: number;
  damageDealt: number;
}

export interface Game {
  world: IWorld;
  phys: PhysWorld;
  scene: SceneManager;
  input: Input;
  bindings: Bindings;
  hud: HUD;
  sfx: SFX;
  music: Music;
  vfx: Vfx;
  fx: Fx;
  meshes: Map<number, THREE.Object3D>;
  bodies: Map<number, RigidBody>;
  player: PlayerState;
  rig: SuitRig | null;
  upgrades: Upgrades;
  taken: Set<string>;
  state: GameState;
  mode: Mode;
  difficulty: Difficulty;
  boss: BossLike | null;
  horde: Horde | null;
  campaign: Campaign | null;
  wave: number;
  kills: number;
  score: number;
  elapsed: number;
  clearTimer: number;
  arena: ArenaInfo | null;
  quality: Quality;
}
