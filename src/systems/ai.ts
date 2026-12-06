// Per-type enemy state machines:
//   Zaku    patrol -> detect(40u) -> close to 25u -> bazooka every 3s
//   Dom     patrol -> detect(35u) -> charge -> heat hawk on contact
//   Gelgoog patrol -> detect(50u) -> strafe + fire every 2s -> retreat <10u
//   Char    aggressive zaku: faster, strafes, fires every 1.2s
import * as THREE from 'three/webgpu';
import { defineQuery } from 'bitecs';
import { AIState, Enemy, EnemyKind, Transform, Velocity } from '../components';
import { CONST, enemyStats } from '../game/constants';
import { damagePlayer, spawnProjectile } from './combat';
import { spawnHitSpark } from './render';
import type { Game } from '../game/types';

const enemyQuery = defineQuery([Enemy]);

function fireAtPlayer(g: Game, eid: number, kind: 'beam' | 'shell'): void {
  const s = enemyStats(Enemy.kind[eid]);
  const pe = g.player.eid;
  const oy = Transform.y[eid] + 0.8;
  const dx = Transform.x[pe] - Transform.x[eid];
  const dz = Transform.z[pe] - Transform.z[eid];
  const d = Math.hypot(dx, dz) || 1;
  const muzzle = new THREE.Vector3(
    Transform.x[eid] + (dx / d) * 1.4,
    oy,
    Transform.z[eid] + (dz / d) * 1.4,
  );
  const dir = new THREE.Vector3(
    Transform.x[pe] - muzzle.x,
    Transform.y[pe] + 1.0 - muzzle.y,
    Transform.z[pe] - muzzle.z,
  ).normalize();
  spawnProjectile(g, muzzle, dir, {
    speed: s.projSpeed ?? 30,
    damage: s.damage ?? 20,
    range: 160,
    splash: s.splash ?? 0,
    fromPlayer: false,
    kind,
    color: 0xff8a50,
  });
  g.sfx.play(kind === 'shell' ? 'bazooka' : 'rifle', 0.35);
}

export function aiSystem(g: Game, dt: number): void {
  const pe = g.player.eid;
  const px = Transform.x[pe];
  const pz = Transform.z[pe];
  const roam = g.arena?.roam ?? CONST.arena.size / 2 - 14;

  for (const eid of enemyQuery(g.world)) {
    const kind = Enemy.kind[eid];
    const s = enemyStats(kind);
    const ex = Transform.x[eid];
    const ez = Transform.z[eid];
    const dx = px - ex;
    const dz = pz - ez;
    const dist = Math.hypot(dx, dz);
    const nx = dx / (dist || 1);
    const nz = dz / (dist || 1);
    Enemy.cooldown[eid] -= dt;
    Enemy.stateTime[eid] -= dt;
    let vx = 0;
    let vz = 0;

    if (Enemy.state[eid] === AIState.Patrol) {
      const wx = Enemy.targetX[eid] - ex;
      const wz = Enemy.targetZ[eid] - ez;
      if (Enemy.stateTime[eid] <= 0 || Math.hypot(wx, wz) < 3) {
        Enemy.targetX[eid] = (Math.random() * 2 - 1) * roam;
        Enemy.targetZ[eid] = (Math.random() * 2 - 1) * roam;
        Enemy.stateTime[eid] = 4 + Math.random() * 3;
      }
      const wl = Math.hypot(wx, wz) || 1;
      vx = (wx / wl) * s.speed * 0.5;
      vz = (wz / wl) * s.speed * 0.5;
      Transform.rotY[eid] = Math.atan2(wx, wz);
      if (dist < s.detect) {
        Enemy.state[eid] = AIState.Engage;
        Enemy.stateTime[eid] = 0;
      }
    } else {
      Transform.rotY[eid] = Math.atan2(dx, dz);

      switch (kind) {
        case EnemyKind.Zaku: {
          const prefer = s.prefer ?? 25;
          if (dist > prefer) {
            vx = nx * s.speed;
            vz = nz * s.speed;
          } else if (Enemy.cooldown[eid] <= 0) {
            fireAtPlayer(g, eid, 'shell');
            Enemy.cooldown[eid] = s.fireInterval ?? 3;
          }
          break;
        }
        case EnemyKind.Dom: {
          vx = nx * s.speed;
          vz = nz * s.speed;
          if (dist < (s.meleeRange ?? 3)) {
            vx = 0;
            vz = 0;
            if (Enemy.cooldown[eid] <= 0) {
              Enemy.cooldown[eid] = s.meleeInterval ?? 1.2;
              spawnHitSpark(g, new THREE.Vector3(px, Transform.y[pe] + 1, pz));
              g.sfx.play('saber', 0.5);
              damagePlayer(g, s.melee ?? 20);
            }
          }
          break;
        }
        case EnemyKind.Gelgoog: {
          const retreatAt = s.retreat ?? 10;
          if (dist < retreatAt) {
            vx = -nx * s.speed;
            vz = -nz * s.speed;
          } else {
            if (Enemy.stateTime[eid] <= 0) {
              Enemy.strafeDir[eid] = Math.random() < 0.5 ? -1 : 1;
              Enemy.stateTime[eid] = 2 + Math.random() * 1.5;
            }
            const ring = Math.max(-0.5, Math.min(0.5, (dist - 30) * 0.06));
            vx = (-nz * Enemy.strafeDir[eid] * 0.8 + nx * ring) * s.speed;
            vz = (nx * Enemy.strafeDir[eid] * 0.8 + nz * ring) * s.speed;
            if (Enemy.cooldown[eid] <= 0) {
              fireAtPlayer(g, eid, 'beam');
              Enemy.cooldown[eid] = s.fireInterval ?? 2;
            }
          }
          break;
        }
        case EnemyKind.Drone: {
          // circle the player at altitude, peppering it with light beams
          const prefer = s.prefer ?? 26;
          if (Enemy.stateTime[eid] <= 0) {
            Enemy.strafeDir[eid] = Math.random() < 0.5 ? -1 : 1;
            Enemy.stateTime[eid] = 2 + Math.random() * 2;
          }
          const ring = Math.max(-1, Math.min(1, (dist - prefer) * 0.12));
          vx = (-nz * Enemy.strafeDir[eid] * 0.8 + nx * ring) * s.speed;
          vz = (nx * Enemy.strafeDir[eid] * 0.8 + nz * ring) * s.speed;
          const ground = g.arena ? g.arena.groundHeight(ex, ez) : 0;
          Velocity.y[eid] = (ground + 8 + Math.sin(g.elapsed * 1.7 + eid) * 1.5 - Transform.y[eid]) * 2.5;
          if (Enemy.cooldown[eid] <= 0 && dist < 80) {
            fireAtPlayer(g, eid, 'beam');
            Enemy.cooldown[eid] = (s.fireInterval ?? 1.8) * (0.8 + Math.random() * 0.4);
          }
          break;
        }
        case EnemyKind.Char: {
          const prefer = s.prefer ?? 22;
          if (Enemy.stateTime[eid] <= 0) {
            Enemy.strafeDir[eid] = Math.random() < 0.5 ? -1 : 1;
            Enemy.stateTime[eid] = 1.5 + Math.random();
          }
          const approach = dist > prefer ? 1 : dist < prefer * 0.6 ? -0.5 : 0;
          vx = (nx * approach + -nz * Enemy.strafeDir[eid] * 0.7) * s.speed;
          vz = (nz * approach + nx * Enemy.strafeDir[eid] * 0.7) * s.speed;
          if (Enemy.cooldown[eid] <= 0 && dist < 60) {
            fireAtPlayer(g, eid, 'shell');
            Enemy.cooldown[eid] = s.fireInterval ?? 1.2;
          }
          break;
        }
      }
    }

    Velocity.x[eid] = vx;
    Velocity.z[eid] = vz;
  }
}
