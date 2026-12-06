// Player locomotion: camera-relative movement, boost walk, quick-dash charges
// with i-frames, and the boost-jump / hover.
import RAPIER from '@dimforge/rapier3d-compat';
import { Transform, Velocity } from '../components';
import { CONST } from '../game/constants';
import { lerpAngle } from '../game/math';
import { spawnAfterimage } from './render';
import type { Game } from '../game/types';

const DOWN = { x: 0, y: -1, z: 0 };

/** Height of the player's feet above whatever is under them (ground or ruin). */
export function clearance(g: Game): number {
  const eid = g.player.eid;
  const body = g.bodies.get(eid);
  const ray = new RAPIER.Ray({ x: Transform.x[eid], y: Transform.y[eid], z: Transform.z[eid] }, DOWN);
  const hit = g.phys.castRay(ray, 60, true, RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, body);
  return hit ? hit.timeOfImpact - 1.8 : 60;
}

export function movementSystem(g: Game, dt: number): void {
  const P = g.player;
  const C = CONST.player;
  const eid = P.eid;
  const overload = P.overload > 0;
  P.iframes = Math.max(0, P.iframes - dt);

  // camera-relative input direction
  const yaw = g.scene.camYaw;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const inX = (g.input.down('right') ? 1 : 0) - (g.input.down('left') ? 1 : 0);
  const inZ = (g.input.down('forward') ? 1 : 0) - (g.input.down('back') ? 1 : 0);
  let mx = fx * inZ + rx * inX;
  let mz = fz * inZ + rz * inX;
  const ml = Math.hypot(mx, mz);
  if (ml > 0) {
    mx /= ml;
    mz /= ml;
  }

  // ground state
  const height = clearance(g);
  const body = g.bodies.get(eid);
  P.vy = body ? body.linvel().y : 0;
  const wasGrounded = P.grounded;
  P.grounded = height < 0.25 && P.vy < 2;
  if (P.grounded && !wasGrounded && P.vy < -6) {
    const hard = Math.min(1, -P.vy / 22);
    g.rig?.land(0.4 + hard * 0.6);
    g.fx.shake(hard * 0.25);
  }

  const boostMax = C.boostMax * g.upgrades.boostMax;
  let speed = C.speed * g.upgrades.speed * (overload ? CONST.specials.overload.speedMult : 1);
  let draining = false;

  // boost walk
  const boosting = g.input.down('boost') && ml > 0 && P.boost > 0 && P.megaCharge < 0;
  if (boosting) {
    speed *= C.runMult;
    P.boost -= C.boostWalkDrain * dt * (overload ? 0.4 : 1);
    draining = true;
  }
  if (P.megaCharge >= 0) speed *= 0.4; // braced while charging
  if (P.shieldUp > 0) speed *= 0.6;

  // dash charges refill one after another
  const maxCharges = C.dashCharges;
  if (P.dashCharges < maxCharges) {
    P.dashCharges = Math.min(maxCharges, P.dashCharges + (dt / C.dashRecharge) * (overload ? 2 : 1));
  }

  // quick dash (ground or air)
  if (g.input.pressed('dash') && P.dashTime <= 0 && P.dashCharges >= 1 && P.megaCharge < 0) {
    P.dashCharges -= 1;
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

  // boost-jump / hover: keep holding the dash key
  P.dashHeld = g.input.down('dash') ? P.dashHeld + dt : 0;
  P.thrusting = P.dashHeld > C.hoverHold && P.boost > 0 && P.dashTime <= 0 && P.megaCharge < 0;
  if (P.thrusting) {
    P.boost -= C.hoverDrain * dt * (overload ? 0.4 : 1);
    draining = true;
  }

  if (draining) P.boostDelay = C.boostRegenDelay;
  else if (P.boostDelay > 0) P.boostDelay -= dt;
  else P.boost = Math.min(boostMax, P.boost + C.boostRegen * dt * (overload ? 2 : 1));
  P.boost = Math.max(0, P.boost);

  if (P.dashTime > 0) {
    P.dashTime -= dt;
    const dashSpeed = C.speed * g.upgrades.speed * C.dashMult;
    Velocity.x[eid] = P.dashX * dashSpeed;
    Velocity.z[eid] = P.dashZ * dashSpeed;
    P.afterimageTimer -= dt;
    if (P.afterimageTimer <= 0) {
      spawnAfterimage(g);
      P.afterimageTimer = C.dashTime / 4;
    }
  } else {
    Velocity.x[eid] = mx * speed;
    Velocity.z[eid] = mz * speed;
  }

  // vertical intent for the physics step: NaN = leave it to gravity
  if (P.dashTime > 0 && !P.grounded) {
    Velocity.y[eid] = 0; // air dashes are level
  } else if (P.thrusting) {
    Velocity.y[eid] = height < C.hoverMaxHeight ? C.hoverRise : 0;
  } else {
    Velocity.y[eid] = NaN;
  }

  // facing: locked target > aim while firing > movement direction
  let targetRot = Transform.rotY[eid];
  if (P.lock >= 0) {
    targetRot = Math.atan2(Transform.x[P.lock] - Transform.x[eid], Transform.z[P.lock] - Transform.z[eid]);
  } else if (g.input.down('rifle') || P.megaCharge >= 0 || P.saber > 0) {
    targetRot = Math.atan2(fx, fz);
  } else if (ml > 0) {
    targetRot = Math.atan2(mx, mz);
  }
  Transform.rotY[eid] = lerpAngle(Transform.rotY[eid], targetRot, 1 - Math.exp(-12 * dt));

  // feed the animation rig
  if (g.rig) {
    const rot = Transform.rotY[eid];
    const vx = Velocity.x[eid];
    const vz = Velocity.z[eid];
    const sp = Math.hypot(vx, vz);
    const fwd = sp > 0.1 ? (vx * Math.sin(rot) + vz * Math.cos(rot)) / sp : 0;
    const right = sp > 0.1 ? (vx * -Math.cos(rot) + vz * Math.sin(rot)) / sp : 0;
    const S = CONST.weapons.saber;
    g.rig.update(dt, {
      speed: sp,
      forward: fwd,
      right,
      boosting,
      dashing: P.dashTime > 0,
      airborne: !P.grounded,
      thrusting: P.thrusting,
      vy: P.vy,
      saber: P.saber > 0 ? 1 - P.saber / S.swing : -1,
      saberCombo: P.saberCombo,
      charge: P.megaCharge >= 0 ? P.megaCharge / CONST.specials.megabeam.charge : -1,
      shield: P.shieldUp > 0,
      aiming: P.lock >= 0 || g.input.down('rifle'),
    });
  }
}
