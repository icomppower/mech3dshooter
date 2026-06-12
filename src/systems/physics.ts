// ECS <-> Rapier sync: push Velocity intents into rigid bodies (preserving
// gravity-driven vertical velocity), step the world, pull positions back.
import { defineQuery } from 'bitecs';
import { Transform, Velocity } from '../components';
import type { Game } from '../game/types';

const moverQuery = defineQuery([Transform, Velocity]);

export function physicsSystem(g: Game, dt: number): void {
  const movers = moverQuery(g.world);
  for (const eid of movers) {
    const body = g.bodies.get(eid);
    if (!body) continue;
    const lv = body.linvel();
    body.setLinvel({ x: Velocity.x[eid], y: lv.y, z: Velocity.z[eid] }, true);
  }
  g.phys.timestep = Math.min(dt, 1 / 30);
  g.phys.step();
  for (const eid of movers) {
    const body = g.bodies.get(eid);
    if (!body) continue;
    const t = body.translation();
    Transform.x[eid] = t.x;
    Transform.y[eid] = t.y;
    Transform.z[eid] = t.z;
  }
}
