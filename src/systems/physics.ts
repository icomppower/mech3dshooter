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
    // Velocity.y is an optional override (player hover / level air dash);
    // NaN or 0-by-default-for-enemies means gravity owns the vertical axis
    const vy = Velocity.y[eid];
    const y = eid === g.player.eid && !Number.isNaN(vy) ? lv.y + (vy - lv.y) * Math.min(1, dt * 9) : lv.y;
    body.setLinvel({ x: Velocity.x[eid], y, z: Velocity.z[eid] }, true);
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
