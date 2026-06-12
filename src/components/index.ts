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
});

export const EnemyKind = { Zaku: 0, Dom: 1, Gelgoog: 2, Char: 3 } as const;
export type EnemyKindId = (typeof EnemyKind)[keyof typeof EnemyKind];

export const AIState = { Patrol: 0, Engage: 1, Attack: 2, Retreat: 3 } as const;
