// Player weapons (rifle / bazooka / saber), heat + vent + overheat, lock-on,
// projectile simulation and damage resolution for both sides.
import * as THREE from 'three/webgpu';
import { addComponent, addEntity, defineQuery, removeEntity } from 'bitecs';
import { Enemy, EnemyKind, Health, Projectile, Transform } from '../components';
import { CONST, enemyStats } from '../game/constants';
import { createBeamMesh, createShellMesh } from '../game/MeshFactory';
import { segPointDistSq } from '../game/math';
import { spawnExplosion, spawnHitSpark, spawnSaberArc, spawnVentSteam } from './render';
import type { Game } from '../game/types';

const enemyQuery = defineQuery([Enemy]);
const projQuery = defineQuery([Projectile]);

export interface ShotOpts {
  speed: number;
  damage: number;
  range: number;
  splash: number;
  fromPlayer: boolean;
  kind: 'beam' | 'shell';
  color?: number;
}

export function spawnProjectile(g: Game, origin: THREE.Vector3, dir: THREE.Vector3, opts: ShotOpts): void {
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
  const mesh = opts.kind === 'beam' ? createBeamMesh(opts.color) : createShellMesh();
  mesh.position.copy(origin);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  g.scene.scene.add(mesh);
  g.meshes.set(eid, mesh);
}

function destroyEntity(g: Game, eid: number): void {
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
  destroyEntity(g, eid);
}

export function damagePlayer(g: Game, dmg: number): void {
  const P = g.player;
  if (P.iframes > 0) return;
  P.shieldDelay = CONST.player.shieldDelay;
  let remaining = dmg;
  if (P.shield > 0) {
    const absorbed = Math.min(P.shield, remaining);
    P.shield -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) Health.hp[P.eid] -= remaining;
  g.hud.flashDamage();
  g.sfx.play('hit', 0.6);
}

function playerAimDir(g: Game, muzzle: THREE.Vector3): THREE.Vector3 {
  const P = g.player;
  if (P.lock >= 0) {
    return new THREE.Vector3(
      Transform.x[P.lock] - muzzle.x,
      Transform.y[P.lock] + 0.6 - muzzle.y,
      Transform.z[P.lock] - muzzle.z,
    ).normalize();
  }
  const dir = g.scene.aimDirection();
  dir.y = Math.max(-0.35, Math.min(0.25, dir.y));
  return dir.normalize();
}

function playerMuzzle(g: Game): THREE.Vector3 {
  const eid = g.player.eid;
  const rot = Transform.rotY[eid];
  return new THREE.Vector3(
    Transform.x[eid] + Math.sin(rot) * 1.2,
    Transform.y[eid] + 1.2,
    Transform.z[eid] + Math.cos(rot) * 1.2,
  );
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
  g.sfx.play('rifle');
}

export function combatSystem(g: Game, dt: number): void {
  const P = g.player;
  const H = CONST.heat;
  const enemies = enemyQuery(g.world);
  const alive = new Set<number>(enemies);

  // ---- timers ----
  P.fireCooldown -= dt;
  P.burstTimer -= dt;
  P.ventCooldown -= dt;
  P.saber -= dt;
  if (P.overheat > 0) {
    P.overheat -= dt;
    if (P.overheat <= 0) P.heat = 0; // reactor vented after lockout
  }
  if (P.venting > 0) {
    P.venting -= dt;
    P.heat = Math.max(0, P.heat - (H.ventAmount / H.ventTime) * dt);
  }
  if (P.shieldDelay > 0) P.shieldDelay -= dt;
  else P.shield = Math.min(CONST.player.shield, P.shield + CONST.player.shieldRegen * dt);

  // ---- lock-on ----
  if (P.lock >= 0 && !alive.has(P.lock)) P.lock = -1;
  if (g.input.wasPressed('KeyE')) {
    const px = Transform.x[P.eid];
    const pz = Transform.z[P.eid];
    const range = CONST.lockRange * g.upgrades.lockRange;
    const inRange = enemies
      .map((eid) => ({ eid, d: Math.hypot(Transform.x[eid] - px, Transform.z[eid] - pz) }))
      .filter((e) => e.d <= range)
      .sort((a, b) => a.d - b.d);
    if (inRange.length === 0) {
      P.lock = -1;
    } else {
      const idx = inRange.findIndex((e) => e.eid === P.lock);
      P.lock = inRange[(idx + 1) % inRange.length].eid;
      g.sfx.play('lock', 0.7);
    }
  }

  // ---- weapon swap / vent ----
  if (g.input.wasPressed('KeyQ')) {
    P.weapon = P.weapon === 'rifle' ? 'bazooka' : 'rifle';
    P.charge = -1;
  }
  if (g.input.wasPressed('KeyR') && P.venting <= 0 && P.ventCooldown <= 0 && P.heat > 0) {
    P.venting = H.ventTime;
    P.ventCooldown = H.ventTime + 0.5;
    g.sfx.play('vent', 0.8);
    spawnVentSteam(
      g,
      new THREE.Vector3(Transform.x[P.eid], Transform.y[P.eid], Transform.z[P.eid]),
      Transform.rotY[P.eid],
    );
  }

  const canFire = P.overheat <= 0 && P.venting <= 0 && P.saber <= 0;

  // ---- beam rifle ----
  if (P.weapon === 'rifle' && canFire && g.input.isMouseDown(0) && P.fireCooldown <= 0 && P.heat < H.max) {
    P.fireCooldown = CONST.weapons.rifle.cooldown;
    P.heat += CONST.weapons.rifle.heat;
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

  // ---- bazooka (0.8s charge, then fires) ----
  if (P.weapon === 'bazooka' && canFire && g.input.wasMousePressed(0) && P.charge < 0 && P.heat < H.max) {
    P.charge = 0;
  }
  if (P.charge >= 0) {
    P.charge += dt;
    if (P.charge >= CONST.weapons.bazooka.charge) {
      P.charge = -1;
      const W = CONST.weapons.bazooka;
      P.heat += W.heat;
      const muzzle = playerMuzzle(g);
      spawnProjectile(g, muzzle, playerAimDir(g, muzzle), {
        speed: W.speed,
        damage: W.damage,
        range: W.range,
        splash: W.splash,
        fromPlayer: true,
        kind: 'shell',
      });
      g.sfx.play('bazooka');
    }
  }

  // ---- overheat trip ----
  if (P.heat >= H.max && P.overheat <= 0) {
    P.heat = H.max;
    P.overheat = H.overheatLock;
    P.charge = -1;
    P.burstShots = 0;
    g.sfx.play('overheat');
  }

  // ---- beam saber ----
  if (g.input.wasMousePressed(2) && P.saber <= 0 && P.venting <= 0) {
    P.saber = CONST.weapons.saber.swing;
    P.saberHit = false;
    g.sfx.play('saber');
    spawnSaberArc(g);
  }
  if (!P.saberHit && P.saber > 0 && P.saber <= CONST.weapons.saber.swing - 0.15) {
    P.saberHit = true;
    const S = CONST.weapons.saber;
    const px = Transform.x[P.eid];
    const pz = Transform.z[P.eid];
    const fx = Math.sin(Transform.rotY[P.eid]);
    const fz = Math.cos(Transform.rotY[P.eid]);
    const cosArc = Math.cos((S.arcDeg / 2) * (Math.PI / 180));
    for (const eid of [...enemies]) {
      const dx = Transform.x[eid] - px;
      const dz = Transform.z[eid] - pz;
      const d = Math.hypot(dx, dz);
      if (d > S.range || d === 0) continue;
      if ((dx / d) * fx + (dz / d) * fz < cosArc) continue;
      spawnHitSpark(g, new THREE.Vector3(Transform.x[eid], Transform.y[eid] + 0.8, Transform.z[eid]));
      damageEnemy(g, eid, S.damage);
    }
  }

  // ---- projectiles ----
  const px = Transform.x[P.eid];
  const py = Transform.y[P.eid];
  const pz = Transform.z[P.eid];
  for (const eid of projQuery(g.world)) {
    const ox = Transform.x[eid];
    const oy = Transform.y[eid];
    const oz = Transform.z[eid];
    const nx = ox + Projectile.vx[eid] * dt;
    const ny = oy + Projectile.vy[eid] * dt;
    const nz = oz + Projectile.vz[eid] * dt;
    Transform.x[eid] = nx;
    Transform.y[eid] = ny;
    Transform.z[eid] = nz;
    Projectile.life[eid] -= dt;

    const fromPlayer = Projectile.fromPlayer[eid] === 1;
    const splash = Projectile.splash[eid];
    const dmg = Projectile.damage[eid];
    let exploded = false;

    if (fromPlayer) {
      for (const target of enemyQuery(g.world)) {
        const radius = Enemy.kind[target] === EnemyKind.Char ? 2.1 : 1.7;
        const distSq = segPointDistSq(
          ox, oy, oz, nx, ny, nz,
          Transform.x[target], Transform.y[target] + 0.6, Transform.z[target],
        );
        if (distSq > radius * radius) continue;
        exploded = true;
        const hitPos = new THREE.Vector3(Transform.x[target], Transform.y[target] + 0.8, Transform.z[target]);
        spawnHitSpark(g, hitPos);
        g.sfx.play('hit', 0.5);
        if (splash > 0) {
          spawnExplosion(g, hitPos, 1.4);
          g.sfx.play('explosion', 0.7);
          for (const e2 of [...enemyQuery(g.world)]) {
            const dd = Math.hypot(Transform.x[e2] - hitPos.x, Transform.z[e2] - hitPos.z);
            if (dd <= splash) damageEnemy(g, e2, dmg);
          }
        } else {
          damageEnemy(g, target, dmg);
        }
        break;
      }
    } else {
      const distSq = segPointDistSq(ox, oy, oz, nx, ny, nz, px, py + 0.6, pz);
      if (distSq < 1.5 * 1.5 && g.player.iframes <= 0) {
        exploded = true;
        spawnHitSpark(g, new THREE.Vector3(px, py + 1, pz));
        if (splash > 0) {
          spawnExplosion(g, new THREE.Vector3(nx, ny, nz), 1.2);
          g.sfx.play('explosion', 0.5);
        }
        damagePlayer(g, dmg);
      }
    }

    // ground impact for shells
    const groundY = g.arena ? g.arena.groundHeight(nx, nz) : 0;
    if (!exploded && ny <= groundY + 0.1 && splash > 0) {
      exploded = true;
      const impact = new THREE.Vector3(nx, groundY + 0.2, nz);
      spawnExplosion(g, impact, 1.2);
      g.sfx.play('explosion', 0.5);
      if (fromPlayer) {
        for (const e2 of [...enemyQuery(g.world)]) {
          const dd = Math.hypot(Transform.x[e2] - nx, Transform.z[e2] - nz);
          if (dd <= splash) damageEnemy(g, e2, dmg);
        }
      } else {
        if (Math.hypot(px - nx, pz - nz) <= splash) damagePlayer(g, dmg);
      }
    }

    if (exploded || Projectile.life[eid] <= 0) destroyEntity(g, eid);
  }
}
