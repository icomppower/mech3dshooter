import { defineComponent, Types } from 'bitecs';

export const Transform = defineComponent({
  x: Types.f32,
  y: Types.f32,
  z: Types.f32,
  rotY: Types.f32,
});

export const Velocity = defineComponent({
  x: Types.f32,
  y: Types.f32,
  z: Types.f32,
});

export const Health = defineComponent({
  hp: Types.f32,
  max: Types.f32,
});

export const PlayerTag = defineComponent();

export const Enemy = defineComponent({
  kind: Types.ui8, // EnemyKind
  state: Types.ui8, // AIState
  stateTime: Types.f32, // time left in current state / repath timer
  cooldown: Types.f32, // weapon / melee cooldown
  targetX: Types.f32, // patrol waypoint
  targetZ: Types.f32,
  strafeDir: Types.f32, // -1 | 1, gelgoog/char sideways direction
});

export const Projectile = defineComponent({
  vx: Types.f32,
  vy: Types.f32,
  vz: Types.f32,
  damage: Types.f32,
  life: Types.f32,
  splash: Types.f32, // 0 = no splash
  fromPlayer: Types.ui8,
  dtype: Types.ui8, // DamageType
  target: Types.i32, // homing target eid, -1 = none
  turn: Types.f32, // homing turn rate, rad/s
});

/** Anything the player can lock on to and hit: enemies and boss parts. */
export const Hittable = defineComponent({
  radius: Types.f32,
  yOff: Types.f32, // aim point above Transform.y
});

/** Campaign foot soldier: moved and drawn by the Horde, not by physics or the enemy AI. */
export const Grunt = defineComponent({ kind: Types.ui8 });

export const DamageType = { Beam: 0, Explosive: 1, Saber: 2 } as const;
export type DamageTypeId = (typeof DamageType)[keyof typeof DamageType];

export const EnemyKind = { Zaku: 0, Dom: 1, Gelgoog: 2, Char: 3, Drone: 4 } as const;
export type EnemyKindId = (typeof EnemyKind)[keyof typeof EnemyKind];

export const AIState = { Patrol: 0, Engage: 1, Attack: 2, Retreat: 3 } as const;
