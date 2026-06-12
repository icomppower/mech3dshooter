// Player locomotion: camera-relative strafe movement, boost dash with
// i-frames and afterimages, boost gauge management, facing.
import { Transform, Velocity } from '../components';
import { CONST } from '../game/constants';
import { lerpAngle } from '../game/math';
import { spawnAfterimage } from './render';
import type { Game } from '../game/types';

export function movementSystem(g: Game, dt: number): void {
  const P = g.player;
  const C = CONST.player;
  const eid = P.eid;
  P.iframes = Math.max(0, P.iframes - dt);

  // camera-relative input direction
  const yaw = g.scene.camYaw;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const inX = (g.input.isDown('KeyD') ? 1 : 0) - (g.input.isDown('KeyA') ? 1 : 0);
  const inZ = (g.input.isDown('KeyW') ? 1 : 0) - (g.input.isDown('KeyS') ? 1 : 0);
  let mx = fx * inZ + rx * inX;
  let mz = fz * inZ + rz * inX;
  const ml = Math.hypot(mx, mz);
  if (ml > 0) {
    mx /= ml;
    mz /= ml;
  }

  const boostMax = C.boostMax * g.upgrades.boostMax;
  let speed = C.speed * g.upgrades.speed;
  if (g.input.isDown('ShiftLeft') || g.input.isDown('ShiftRight')) speed *= C.runMult;
  if (P.boost <= 0) speed *= 0.85; // exhausted boost = sluggish

  // boost dash
  if (g.input.wasPressed('Space') && P.dashTime <= 0 && P.boost >= C.boostCost) {
    P.boost -= C.boostCost;
    P.dashTime = C.dashTime;
    P.iframes = Math.max(P.iframes, C.iframeTime);
    if (ml > 0) {
      P.dashX = mx;
      P.dashZ = mz;
    } else {
      P.dashX = Math.sin(Transform.rotY[eid]);
      P.dashZ = Math.cos(Transform.rotY[eid]);
    }
    P.afterimageTimer = 0;
    g.sfx.play('boost');
  }

  if (P.dashTime > 0) {
    P.dashTime -= dt;
    const dashSpeed = C.speed * g.upgrades.speed * C.dashMult;
    Velocity.x[eid] = P.dashX * dashSpeed;
    Velocity.z[eid] = P.dashZ * dashSpeed;
    // 5 ghost afterimages over the dash
    P.afterimageTimer -= dt;
    if (P.afterimageTimer <= 0) {
      spawnAfterimage(g);
      P.afterimageTimer = C.dashTime / 5;
    }
  } else {
    Velocity.x[eid] = mx * speed;
    Velocity.z[eid] = mz * speed;
    P.boost = Math.min(boostMax, P.boost + C.boostRegen * dt);
  }

  // facing: locked target > movement direction
  let targetRot = Transform.rotY[eid];
  if (P.lock >= 0) {
    targetRot = Math.atan2(Transform.x[P.lock] - Transform.x[eid], Transform.z[P.lock] - Transform.z[eid]);
  } else if (ml > 0) {
    targetRot = Math.atan2(mx, mz);
  }
  Transform.rotY[eid] = lerpAngle(Transform.rotY[eid], targetRot, 1 - Math.exp(-10 * dt));
}
