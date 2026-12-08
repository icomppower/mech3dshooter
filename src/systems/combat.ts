// Player weapons (rifle / bazooka / saber combo), heat + vent + overheat,
// lock-on, projectile simulation and damage resolution for both sides.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity, defineQuery, hasComponent, removeEntity } from 'bitecs';
import { DamageType, Enemy, EnemyKind, Health, Hittable, Projectile, Transform, Velocity, type DamageTypeId } from '../components';
import { CONST, enemyStats } from '../game/constants';
import { createBeamMesh, createShellMesh } from '../game/MeshFactory';
import { segPointDistSq } from '../game/math';
import { spawnExplosion, spawnHitSpark, spawnSaberArc, spawnVentSteam } from './render';
import { specialsSystem } from './specials';
import type { Game } from '../game/types';

const enemyQuery = defineQuery([Enemy]);
const projQuery = defineQuery([Projectile]);
const hittableQuery = defineQuery([Hittable, Transform]);

export interface ShotOpts {
  speed: number;
  damage: number;
  range: number;
  splash: number;
  fromPlayer: boolean;
  kind: 'beam' | 'shell';
  color?: number;
  dtype?: DamageTypeId;
  /** Homing: eid to chase and turn rate in rad/s. */
  target?: number;
  turn?: number;
  scale?: number;
}

export function hittables(g: Game): number[] {
  return [...hittableQuery(g.world)];
}

/** Point to shoot at for a hittable entity. */
export function aimPoint(eid: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Transform.x[eid], Transform.y[eid] + Hittable.yOff[eid], Transform.z[eid]);
}

export function nearestHittable(g: Game, from: THREE.Vector3, maxRange: number, exclude = -1): number {
  let best = -1;
  let bestD = maxRange;
  for (const eid of hittableQuery(g.world)) {
    if (eid === exclude) continue;
    const d = Math.hypot(Transform.x[eid] - from.x, Transform.y[eid] - from.y, Transform.z[eid] - from.z) - Hittable.radius[eid];
    if (d < bestD) {
      bestD = d;
      best = eid;
    }
  }
  return best;
}

export function spawnProjectile(g: Game, origin: THREE.Vector3, dir: THREE.Vector3, opts: ShotOpts): number {
  const eid = addEntity(g.world);
  addComponent(g.world, Transform, eid);
  addComponent(g.world, Projectile, eid);
  Transform.x[eid] = origin.x;
  Transform.y[eid] = origin.y;
  Transform.z[eid] = origin.z;
  Transform.rotY[eid] = 0;
  Projectile.vx[eid] = dir.x * opts.speed;
  Projectile.vy[eid] = dir.y * opts.speed;
  Projectile.vz[eid] = dir.z * opts.speed;
  Projectile.damage[eid] = opts.damage;
  Projectile.life[eid] = opts.range / opts.speed;
  Projectile.splash[eid] = opts.splash;
  Projectile.fromPlayer[eid] = opts.fromPlayer ? 1 : 0;
  Projectile.dtype[eid] = opts.dtype ?? (opts.kind === 'shell' ? DamageType.Explosive : DamageType.Beam);
  Projectile.target[eid] = opts.target ?? -1;
  Projectile.turn[eid] = opts.turn ?? 0;
  const mesh = opts.kind === 'beam' ? createBeamMesh(opts.color) : createShellMesh();
  if (opts.scale) mesh.scale.setScalar(opts.scale);
  mesh.position.copy(origin);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  g.scene.scene.add(mesh);
  g.meshes.set(eid, mesh);
  return eid;
}

export function destroyEntity(g: Game, eid: number): void {
  const mesh = g.meshes.get(eid);
  if (mesh) {
    g.scene.scene.remove(mesh);
    g.meshes.delete(eid);
  }
  const body = g.bodies.get(eid);
  if (body) {
    g.phys.removeRigidBody(body);
    g.bodies.delete(eid);
  }
  removeEntity(g.world, eid);
}

/**
 * Player damage against any hittable. Applies the difficulty multiplier,
 * routes boss parts to the boss, feeds the Overload meter.
 */
export function dealDamage(g: Game, eid: number, dmg: number, kind: DamageTypeId, pos: THREE.Vector3): number {
  if (!hasComponent(g.world, Hittable, eid)) return 0;
  const P = g.player;
  let amount = dmg * g.difficulty.playerDamage * g.upgrades.power;
  let weak = false;
  let grunt = false;
  if (g.boss && g.boss.owns(eid)) {
    const before = amount;
    amount = g.boss.damagePart(eid, amount, kind, pos);
    weak = amount > before * 1.01;
  } else if (g.horde?.owns(eid)) {
    grunt = true;
    g.horde.damage(eid, amount, kind);
  } else {
    damageEnemy(g, eid, amount);
  }
  if (amount > 0) {
    P.damageDealt += amount;
    if (P.overload <= 0) P.ult = Math.min(100, P.ult + amount * CONST.specials.overload.gainPerDamage);
  }
  // a crowd would bury the screen in numbers
  if (!grunt) g.fx.damageNumber(pos, amount, weak);
  return amount;
}

export function damageEnemy(g: Game, eid: number, dmg: number): void {
  Health.hp[eid] -= dmg;
  if (Health.hp[eid] > 0) return;
  const kind = Enemy.kind[eid];
  const pos = new THREE.Vector3(Transform.x[eid], Transform.y[eid], Transform.z[eid]);
  spawnExplosion(g, pos, kind === EnemyKind.Char ? 2.2 : 1.3);
  g.sfx.play('explosion');
  g.kills += 1;
  g.score += enemyStats(kind).score;
  if (g.player.lock === eid) g.player.lock = -1;
  g.campaign?.onEnemyKilled(eid, pos);
  destroyEntity(g, eid);
}

/**
 * Damage to the player. `blockable: false` ignores the raised shield (only a
 * perfect deflect, handled by the caller, stops those).
 */
export function damagePlayer(g: Game, dmg: number, blockable = true, ignoreIframes = false): void {
  const P = g.player;
  if (P.iframes > 0 && !ignoreIframes) return;
  let remaining = dmg * g.difficulty.bossDamage * g.upgrades.armor;
  if (blockable && P.shieldUp > 0) {
    remaining *= 1 - CONST.specials.shield.block;
    g.sfx.play('lock', 0.5);
  }
  P.shieldDelay = CONST.player.shieldDelay;
  P.damageTaken += remaining;
  if (P.shield > 0) {
    const absorbed = Math.min(P.shield, remaining);
    P.shield -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) Health.hp[P.eid] -= remaining;
  g.hud.flashDamage();
  g.fx.shake(Math.min(0.5, dmg / 120));
  g.sfx.play('hit', 0.6);
}

export function playerMuzzle(g: Game): THREE.Vector3 {
  const out = new THREE.Vector3();
  if (g.rig) return g.rig.muzzle(out);
  const eid = g.player.eid;
  const rot = Transform.rotY[eid];
  return out.set(Transform.x[eid] + Math.sin(rot) * 1.2, Transform.y[eid] + 1.2, Transform.z[eid] + Math.cos(rot) * 1.2);
}

/** Direction from `muzzle` to the lock target, or along the camera when free-aiming. */
export function playerAimDir(g: Game, muzzle: THREE.Vector3, shotSpeed = CONST.weapons.rifle.speed): THREE.Vector3 {
  const P = g.player;
  if (P.lock >= 0) {
    const at = aimPoint(P.lock);
    // fast boss parts report a velocity: the fire-control computer leads them
    if (g.boss?.owns(P.lock) && hasComponent(g.world, Velocity, P.lock)) {
      const lead = at.distanceTo(muzzle) / shotSpeed;
      at.x += Velocity.x[P.lock] * lead;
      at.y += Velocity.y[P.lock] * lead;
      at.z += Velocity.z[P.lock] * lead;
    }
    return at.sub(muzzle).normalize();
  }
  // converge on the point the crosshair is over, well down-range
  const cam = g.scene.camera;
  const dir = g.scene.aimDirection();
  const focus = cam.position.clone().addScaledVector(dir, 140);
  return focus.sub(muzzle).normalize();
}

/** Add weapon heat; returns false (and does nothing) if weapons are locked out. */
export function addHeat(g: Game, amount: number): void {
  if (g.player.overload > 0) return;
  g.player.heat += amount;
}

function fireRifle(g: Game): void {
  const W = CONST.weapons.rifle;
  const muzzle = playerMuzzle(g);
  spawnProjectile(g, muzzle, playerAimDir(g, muzzle), {
    speed: W.speed,
    damage: W.damage * g.upgrades.rifleDmg,
    range: W.range,
    splash: 0,
    fromPlayer: true,
    kind: 'beam',
  });
  g.rig?.kick(0.7);
  g.sfx.play('rifle');
}

function explode(g: Game, pos: THREE.Vector3, splash: number, dmg: number, fromPlayer: boolean, size = 1.3, direct = -1): void {
  spawnExplosion(g, pos, size);
  g.sfx.play('explosion', 0.6);
  g.fx.impact(pos, 'blast', size);
  if (fromPlayer) {
    // a boss is one target: the blast hurts only the part it landed closest to
    let bossPart = -1;
    let bossDist = splash;
    for (const e of hittables(g)) {
      const d = aimPoint(e).distanceTo(pos) - Hittable.radius[e];
      if (d > splash) continue;
      if (g.boss?.owns(e)) {
        // the part that was hit directly wins; otherwise the closest one
        const score = e === direct ? -1 : d;
        if (score < bossDist) {
          bossDist = score;
          bossPart = e;
        }
      } else {
        dealDamage(g, e, dmg, DamageType.Explosive, aimPoint(e));
      }
    }
    if (bossPart >= 0) dealDamage(g, bossPart, dmg, DamageType.Explosive, pos.clone());
  } else {
    const p = g.player.eid;
    if (Math.hypot(Transform.x[p] - pos.x, Transform.y[p] - pos.y, Transform.z[p] - pos.z) <= splash + 1) damagePlayer(g, dmg);
  }
}

const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
let lastStaticCollider = -1;

/** Distance along a segment to the first ruin/terrain hit, or -1. */
export function staticHit(g: Game, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number): number {
  ray.origin = { x: ox, y: oy, z: oz };
  ray.dir = { x: dx, y: dy, z: dz };
  const hit = g.phys.castRay(ray, len, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
  lastStaticCollider = hit ? hit.collider.handle : -1;
  return hit ? hit.timeOfImpact : -1;
}

/** Collider handle of the most recent `staticHit` (-1 if it missed). */
export function lastStaticHandle(): number {
  return lastStaticCollider;
}

export function combatSystem(g: Game, dt: number): void {
  const P = g.player;
  const H = CONST.heat;
  const overload = P.overload > 0;

  // ---- timers ----
  P.fireCooldown -= dt;
  P.bazookaCooldown -= dt;
  P.burstTimer -= dt;
  P.ventCooldown -= dt;
  if (P.saber > 0) {
    P.saber -= dt;
    if (P.saber <= 0) P.saberIdle = 0;
  } else {
    P.saberIdle += dt;
  }
  if (P.overheat > 0) {
    P.overheat -= dt;
    if (P.overheat <= 0) P.heat = 0; // reactor vented after lockout
  }
  if (P.venting > 0) {
    P.venting -= dt;
    P.heat = Math.max(0, P.heat - (H.ventAmount / H.ventTime) * dt);
  } else if (P.overheat <= 0) {
    P.heat = Math.max(0, P.heat - H.coolRate * dt);
  }
  if (overload) P.heat = Math.max(0, P.heat - 60 * dt);
  if (P.shieldDelay > 0) P.shieldDelay -= dt;
  else P.shield = Math.min(CONST.player.shield, P.shield + CONST.player.shieldRegen * dt);

  // ---- lock-on: cycles boss weak points in order, otherwise nearest-first ----
  if (P.lock >= 0 && !hasComponent(g.world, Hittable, P.lock)) P.lock = -1;
  if (g.input.pressed('lock')) {
    const px = Transform.x[P.eid];
    const pz = Transform.z[P.eid];
    const range = CONST.lockRange * g.upgrades.lockRange;
    const within = (eid: number) => Math.hypot(Transform.x[eid] - px, Transform.z[eid] - pz) - Hittable.radius[eid] <= range;
    let order: number[];
    if (g.boss && !g.boss.dead) {
      order = g.boss.lockTargets().filter(within);
    } else {
      order = hittables(g)
        .filter(within)
        .sort((a, b) => Math.hypot(Transform.x[a] - px, Transform.z[a] - pz) - Math.hypot(Transform.x[b] - px, Transform.z[b] - pz));
    }
    if (order.length === 0) {
      P.lock = -1;
    } else {
      const idx = order.indexOf(P.lock);
      P.lock = idx === order.length - 1 && !g.boss ? -1 : order[(idx + 1) % order.length];
      if (P.lock >= 0) g.sfx.play('lock', 0.7);
    }
  }

  // ---- vent ----
  if (g.input.pressed('vent') && P.venting <= 0 && P.ventCooldown <= 0 && P.heat > 0) {
    P.venting = H.ventTime;
    P.ventCooldown = H.ventTime + 0.5;
    g.sfx.play('vent', 0.8);
    spawnVentSteam(g, new THREE.Vector3(Transform.x[P.eid], Transform.y[P.eid], Transform.z[P.eid]), Transform.rotY[P.eid]);
  }

  const canFire = P.overheat <= 0 && P.venting <= 0 && P.saber <= 0 && P.megaCharge < 0 && P.shieldUp <= 0;

  // ---- beam rifle ----
  if (canFire && g.input.locked && g.input.down('rifle') && P.fireCooldown <= 0 && P.heat < H.max) {
    P.fireCooldown = CONST.weapons.rifle.cooldown;
    addHeat(g, CONST.weapons.rifle.heat);
    fireRifle(g);
    if (g.upgrades.burst) {
      P.burstShots = 2;
      P.burstTimer = 0.08;
    }
  }
  if (P.burstShots > 0 && P.burstTimer <= 0 && P.overheat <= 0) {
    P.burstShots -= 1;
    P.burstTimer = 0.08;
    fireRifle(g);
  }

  // ---- bazooka ----
  if (canFire && g.input.pressed('bazooka') && P.bazookaCooldown <= 0 && P.heat < H.max) {
    const W = CONST.weapons.bazooka;
    P.bazookaCooldown = W.cooldown;
    addHeat(g, W.heat);
    const muzzle = playerMuzzle(g);
    spawnProjectile(g, muzzle, playerAimDir(g, muzzle), {
      speed: W.speed,
      damage: W.damage * g.upgrades.bazookaDmg,
      range: W.range,
      splash: W.splash * g.upgrades.splash,
      fromPlayer: true,
      kind: 'shell',
    });
    g.rig?.kick(1.4);
    g.fx.shake(0.12);
    g.sfx.play('bazooka');
  }

  // ---- specials (slots 1-5) ----
  specialsSystem(g, dt, canFire);

  // ---- overheat trip ----
  if (P.heat >= H.max && P.overheat <= 0) {
    P.heat = H.max;
    P.overheat = H.overheatLock;
    P.megaCharge = -1;
    P.burstShots = 0;
    g.sfx.play('overheat');
  }

  // ---- beam saber: 3-hit combo, no heat ----
  const S = CONST.weapons.saber;
  if (g.input.locked && g.input.pressed('saber') && P.saber <= 0 && P.venting <= 0 && P.megaCharge < 0) {
    P.saberCombo = P.saberIdle < S.comboWindow ? (P.saberCombo + 1) % 3 : 0;
    P.saber = S.swing * (P.saberCombo === 2 ? 1.25 : 1);
    P.saberHit = false;
    g.sfx.play('saber');
    spawnSaberArc(g, P.saberCombo);
    // step into the swing
    const rot = Transform.rotY[P.eid];
    P.dashX = Math.sin(rot);
    P.dashZ = Math.cos(rot);
  }
  if (!P.saberHit && P.saber > 0 && P.saber <= S.swing * 0.55) {
    P.saberHit = true;
    const px = Transform.x[P.eid];
    const py = Transform.y[P.eid];
    const pz = Transform.z[P.eid];
    const fx = Math.sin(Transform.rotY[P.eid]);
    const fz = Math.cos(Transform.rotY[P.eid]);
    const cosArc = Math.cos((S.arcDeg / 2) * (Math.PI / 180));
    const mult = (S.combo[P.saberCombo] ?? 1) * g.upgrades.saberDmg;
    const reach = S.range * g.upgrades.saberRange;
    let landed = 0;
    for (const eid of hittables(g)) {
      const dx = Transform.x[eid] - px;
      const dz = Transform.z[eid] - pz;
      const d = Math.hypot(dx, dz);
      const rad = Hittable.radius[eid];
      if (d - rad > reach) continue;
      if (Math.abs(Transform.y[eid] + Hittable.yOff[eid] - py) > 5 + rad) continue;
      if (d > rad && (dx / d) * fx + (dz / d) * fz < cosArc) continue;
      const pos = aimPoint(eid);
      // clamp the spark to arm's reach on big targets
      if (d > reach) pos.set(px + (dx / d) * reach, py + 1, pz + (dz / d) * reach);
      if (landed < 4) spawnHitSpark(g, pos);
      dealDamage(g, eid, S.damage * mult, DamageType.Saber, pos);
      landed += 1;
    }
    if (landed > 0) {
      g.fx.hitStop(P.saberCombo === 2 ? 4 : 2);
      g.fx.shake(P.saberCombo === 2 ? 0.3 : 0.14);
      g.sfx.play('hit', 0.8);
    }
  }

  // ---- projectiles ----
  const px = Transform.x[P.eid];
  const py = Transform.y[P.eid];
  const pz = Transform.z[P.eid];
  const hitPos = new THREE.Vector3();
  for (const eid of projQuery(g.world)) {
    // homing
    const tgt = Projectile.target[eid];
    if (tgt >= 0 && Projectile.turn[eid] > 0) {
      if (hasComponent(g.world, Hittable, tgt)) {
        const v = new THREE.Vector3(Projectile.vx[eid], Projectile.vy[eid], Projectile.vz[eid]);
        const speed = v.length();
        const want = aimPoint(tgt).sub(new THREE.Vector3(Transform.x[eid], Transform.y[eid], Transform.z[eid])).normalize();
        const cur = v.divideScalar(speed);
        const angle = cur.angleTo(want);
        if (angle > 1e-4) cur.lerp(want, Math.min(1, (Projectile.turn[eid] * dt) / angle)).normalize();
        Projectile.vx[eid] = cur.x * speed;
        Projectile.vy[eid] = cur.y * speed;
        Projectile.vz[eid] = cur.z * speed;
        g.meshes.get(eid)?.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), cur);
      } else {
        Projectile.target[eid] = nearestHittable(g, new THREE.Vector3(Transform.x[eid], Transform.y[eid], Transform.z[eid]), 200);
      }
    }

    const ox = Transform.x[eid];
    const oy = Transform.y[eid];
    const oz = Transform.z[eid];
    const stepX = Projectile.vx[eid] * dt;
    const stepY = Projectile.vy[eid] * dt;
    const stepZ = Projectile.vz[eid] * dt;
    const nx = ox + stepX;
    const ny = oy + stepY;
    const nz = oz + stepZ;
    Transform.x[eid] = nx;
    Transform.y[eid] = ny;
    Transform.z[eid] = nz;
    Projectile.life[eid] -= dt;

    const fromPlayer = Projectile.fromPlayer[eid] === 1;
    const splash = Projectile.splash[eid];
    const dmg = Projectile.damage[eid];
    const dtype = Projectile.dtype[eid] as DamageTypeId;
    let done = false;

    if (fromPlayer) {
      for (const target of hittables(g)) {
        // homing rounds have a proximity fuse
        const radius = Hittable.radius[target] + (Projectile.turn[eid] > 0 ? 1.4 : 0);
        const tx = Transform.x[target];
        const ty = Transform.y[target] + Hittable.yOff[target];
        const tz = Transform.z[target];
        if (segPointDistSq(ox, oy, oz, nx, ny, nz, tx, ty, tz) > radius * radius) continue;
        done = true;
        // impact point on the target's surface, facing the shot
        hitPos.set(ox - tx, oy - ty, oz - tz).normalize().multiplyScalar(radius).add(new THREE.Vector3(tx, ty, tz));
        spawnHitSpark(g, hitPos);
        g.sfx.play('hit', 0.5);
        if (splash > 0) explode(g, hitPos.clone(), splash, dmg, true, 1.4, target);
        else dealDamage(g, target, dmg, dtype, hitPos.clone());
        break;
      }
    } else {
      const distSq = segPointDistSq(ox, oy, oz, nx, ny, nz, px, py + 0.6, pz);
      if (distSq < 1.6 * 1.6 && P.iframes <= 0) {
        if (P.shieldPerfect > 0 && splash === 0) {
          // perfect deflect: send it back, harder
          const back = nearestHittable(g, new THREE.Vector3(px, py, pz), 400);
          const speed = Math.hypot(Projectile.vx[eid], Projectile.vy[eid], Projectile.vz[eid]) * 1.5;
          const dir = back >= 0
            ? aimPoint(back).sub(new THREE.Vector3(nx, ny, nz)).normalize()
            : new THREE.Vector3(-Projectile.vx[eid], -Projectile.vy[eid], -Projectile.vz[eid]).normalize();
          Projectile.vx[eid] = dir.x * speed;
          Projectile.vy[eid] = dir.y * speed;
          Projectile.vz[eid] = dir.z * speed;
          Projectile.fromPlayer[eid] = 1;
          Projectile.damage[eid] = dmg * CONST.specials.shield.reflectMult;
          Projectile.life[eid] = 4;
          g.meshes.get(eid)?.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
          spawnHitSpark(g, new THREE.Vector3(nx, ny, nz));
          g.sfx.play('lock', 1);
          g.fx.hitStop(2);
          continue;
        }
        done = true;
        spawnHitSpark(g, new THREE.Vector3(px, py + 1, pz));
        if (splash > 0) explode(g, new THREE.Vector3(nx, ny, nz), splash, dmg, false, 1.2);
        else damagePlayer(g, dmg);
      }
    }

    // ruins and terrain stop everything
    if (!done) {
      const len = Math.hypot(stepX, stepY, stepZ);
      if (len > 1e-5) {
        const toi = staticHit(g, ox, oy, oz, stepX / len, stepY / len, stepZ / len, len);
        if (toi >= 0) {
          done = true;
          hitPos.set(ox + (stepX / len) * toi, oy + (stepY / len) * toi, oz + (stepZ / len) * toi);
          if (splash > 0) explode(g, hitPos.clone(), splash, dmg, fromPlayer, 1.2);
          else {
            spawnHitSpark(g, hitPos);
            g.fx.impact(hitPos, 'beam', 0.6);
          }
        }
      }
    }

    if (done || Projectile.life[eid] <= 0) destroyEntity(g, eid);
  }
  void enemyQuery;
}
