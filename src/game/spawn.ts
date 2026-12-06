// Enemy spawning, shared by Training waves and bosses that bring escorts.
import type * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity } from 'bitecs';
import { AIState, Enemy, EnemyKind, Health, Hittable, Transform, Velocity, type EnemyKindId } from '../components';
import { enemyStats } from './constants';
import { createEnemyMesh } from './MeshFactory';
import { ACTOR_GROUPS } from '../arena/Wreckage';
import type { Game } from './types';

export function makeBody(g: Game, x: number, y: number, z: number, halfH: number, r: number): RAPIER.RigidBody {
  const body = g.phys.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).lockRotations().setLinearDamping(0.3),
  );
  // suits ignore loose debris (and it ignores them)
  g.phys.createCollider(RAPIER.ColliderDesc.capsule(halfH, r).setCollisionGroups(ACTOR_GROUPS), body);
  return body;
}

export function spawnEnemy(g: Game, kind: EnemyKindId, pos: THREE.Vector3): number {
  const s = enemyStats(kind);
  const eid = addEntity(g.world);
  addComponent(g.world, Transform, eid);
  addComponent(g.world, Velocity, eid);
  addComponent(g.world, Health, eid);
  addComponent(g.world, Enemy, eid);
  addComponent(g.world, Hittable, eid);
  const big = kind === EnemyKind.Char;
  const flying = kind === EnemyKind.Drone;
  Hittable.radius[eid] = big ? 2.1 : flying ? 1.5 : 1.7;
  Hittable.yOff[eid] = flying ? 0 : 0.6;
  Transform.x[eid] = pos.x;
  Transform.y[eid] = pos.y;
  Transform.z[eid] = pos.z;
  Transform.rotY[eid] = Math.atan2(-pos.x, -pos.z);
  Velocity.y[eid] = flying ? 0 : NaN; // NaN = gravity owns the vertical axis
  Health.hp[eid] = s.hp;
  Health.max[eid] = s.hp;
  Enemy.kind[eid] = kind;
  Enemy.state[eid] = flying ? AIState.Engage : AIState.Patrol;
  Enemy.stateTime[eid] = 0;
  Enemy.cooldown[eid] = 1 + Math.random() * 1.5;
  Enemy.targetX[eid] = pos.x;
  Enemy.targetZ[eid] = pos.z;
  Enemy.strafeDir[eid] = Math.random() < 0.5 ? -1 : 1;
  const mesh = createEnemyMesh(kind);
  mesh.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  g.scene.scene.add(mesh);
  g.meshes.set(eid, mesh);
  const body = flying ? makeBody(g, pos.x, pos.y, pos.z, 0.3, 0.8) : makeBody(g, pos.x, pos.y, pos.z, big ? 1.1 : 1.0, big ? 0.95 : 0.85);
  if (flying) body.setGravityScale(0, true);
  g.bodies.set(eid, body);
  return eid;
}
