// The five specials on slots 1-5: missile pod, remote drones, charged
// mega-beam, shield deflect and the Overload burst.
import { t } from '../i18n';
import * as THREE from 'three/webgpu';
import { hasComponent } from 'bitecs';
import { DamageType, Hittable, Transform } from '../components';
import { CONST } from '../game/constants';
import { createDroneMesh } from '../game/MeshFactory';
import { segPointDistSq } from '../game/math';
import { addHeat, aimPoint, dealDamage, hittables, lastStaticHandle, nearestHittable, playerAimDir, playerMuzzle, spawnProjectile, staticHit } from './combat';
import { spawnBeamFlash, spawnExplosion, spawnShieldFlash } from './render';
import type { SpecialId } from './bindings';
import type { Game } from '../game/types';

interface Drone {
  mesh: THREE.Object3D;
  fire: number;
}
interface MissileVolley {
  left: number;
  timer: number;
  targets: number[];
}

// transient per-run state that is purely presentational / scheduling
const drones: Drone[] = [];
let volley: MissileVolley | null = null;

export function resetSpecials(g: Game): void {
  for (const d of drones) g.scene.scene.remove(d.mesh);
  drones.length = 0;
  volley = null;
}

/** 0 = ready, 1 = just used. For the HUD. */
export function specialCooldown(g: Game, id: SpecialId): number {
  const total = CONST.specials[id].cooldown;
  return Math.max(0, Math.min(1, g.player.cooldowns[id] / total));
}

export function specialReady(g: Game, id: SpecialId): boolean {
  const P = g.player;
  if (P.cooldowns[id] > 0) return false;
  if (id === 'overload') return P.ult >= 100 && P.overload <= 0;
  if (id === 'drones') return P.dronesTime <= 0;
  if (id === 'megabeam') return P.heat < CONST.heat.max && P.overheat <= 0;
  return true;
}

function playerPos(g: Game, out = new THREE.Vector3()): THREE.Vector3 {
  const e = g.player.eid;
  return out.set(Transform.x[e], Transform.y[e], Transform.z[e]);
}

function launchMissiles(g: Game): void {
  const M = CONST.specials.missiles;
  const P = g.player;
  // spread over what is in front: the lock first, then the nearest others
  const pos = playerPos(g);
  const pool = hittables(g)
    .map((e) => ({ e, d: aimPoint(e).distanceTo(pos) }))
    .filter((t) => t.d < 260)
    .sort((a, b) => a.d - b.d)
    .map((t) => t.e);
  const targets: number[] = [];
  if (P.lock >= 0) targets.push(P.lock);
  for (const e of pool) if (!targets.includes(e) && targets.length < 4) targets.push(e);
  volley = { left: M.count, timer: 0, targets };
}

function fireMissile(g: Game, index: number, targets: number[]): void {
  const M = CONST.specials.missiles;
  const pos = playerPos(g);
  const rot = Transform.rotY[g.player.eid];
  const side = index % 2 === 0 ? -1 : 1;
  const fan = (Math.floor(index / 2) + 0.5) * 0.22 * side;
  // out of the backpack, up and outward, then they turn in
  const dir = new THREE.Vector3(Math.sin(rot + fan * 2.2) * 0.55, 0.8, Math.cos(rot + fan * 2.2) * 0.55).normalize();
  const origin = g.rig ? g.rig.backpackWorld(new THREE.Vector3()) : pos.clone();
  origin.y += 0.6;
  origin.x += Math.cos(rot) * side * 0.4;
  origin.z -= Math.sin(rot) * side * 0.4;
  spawnProjectile(g, origin, dir, {
    speed: M.speed,
    damage: M.damage,
    range: M.speed * 6,
    splash: M.splash,
    fromPlayer: true,
    kind: 'shell',
    target: targets.length ? targets[index % targets.length] : -1,
    turn: M.turn,
    scale: 0.7,
  });
  g.sfx.play('bazooka', 0.35);
}

function fireMegaBeam(g: Game): void {
  const M = CONST.specials.megabeam;
  const muzzle = playerMuzzle(g);
  const dir = playerAimDir(g, muzzle);
  const toi = staticHit(g, muzzle.x, muzzle.y, muzzle.z, dir.x, dir.y, dir.z, M.range);
  const len = toi >= 0 ? toi : M.range;
  const end = muzzle.clone().addScaledVector(dir, len);
  // every enemy in the beam is hit; a boss takes it once, on the locked part
  // if the beam crosses it, otherwise on the part nearest the beam's axis
  let bossPart = -1;
  let bossBest = Infinity;
  for (const e of hittables(g)) {
    const p = aimPoint(e);
    const reach = M.width + Hittable.radius[e];
    const dSq = segPointDistSq(muzzle.x, muzzle.y, muzzle.z, end.x, end.y, end.z, p.x, p.y, p.z);
    if (dSq > reach * reach) continue;
    if (g.boss?.owns(e)) {
      const score = e === g.player.lock ? -1 : Math.sqrt(dSq) - Hittable.radius[e];
      if (score < bossBest) {
        bossBest = score;
        bossPart = e;
      }
    } else {
      dealDamage(g, e, M.damage, DamageType.Beam, p);
    }
  }
  if (bossPart >= 0) dealDamage(g, bossPart, M.damage, DamageType.Beam, aimPoint(bossPart));
  spawnBeamFlash(g, muzzle, end, M.width * 0.5);
  if (toi >= 0) {
    spawnExplosion(g, end, 2.2);
    g.fx.impact(end, 'megabeam', 2.4);
    g.arena?.damageRuinCollider(lastStaticHandle(), 380, muzzle);
  }
  addHeat(g, M.heat);
  g.rig?.kick(1.6);
  g.fx.shake(0.55);
  g.scene.postfx.kick(1.3);
  g.sfx.play('megabeam');
  g.arena?.blast(muzzle, 1.6);
}

export function specialsSystem(g: Game, dt: number, canFire: boolean): void {
  const P = g.player;
  const S = CONST.specials;
  for (const id of Object.keys(P.cooldowns) as SpecialId[]) P.cooldowns[id] = Math.max(0, P.cooldowns[id] - dt);
  P.shieldUp = Math.max(0, P.shieldUp - dt);
  P.shieldPerfect = Math.max(0, P.shieldPerfect - dt);
  if (P.overload > 0) {
    P.overload -= dt;
    P.ult = Math.max(0, (P.overload / S.overload.duration) * 100);
  }

  // ---- triggers ----
  for (let slot = 0; slot < 5; slot++) {
    const id = g.bindings.slots[slot];
    const action = g.bindings.slotAction(slot);
    if (!g.input.pressed(action) || !g.input.locked) continue;
    if (!specialReady(g, id)) {
      g.sfx.play('hit', 0.25);
      continue;
    }
    switch (id) {
      case 'missiles':
        if (!canFire) break;
        P.cooldowns.missiles = S.missiles.cooldown;
        launchMissiles(g);
        break;
      case 'drones':
        P.cooldowns.drones = S.drones.cooldown;
        P.dronesTime = S.drones.duration;
        for (let i = 0; i < S.drones.count; i++) {
          const mesh = createDroneMesh();
          g.scene.scene.add(mesh);
          drones.push({ mesh, fire: 0.3 + i * (S.drones.fireInterval / S.drones.count) });
        }
        g.sfx.play('lock', 0.9);
        break;
      case 'megabeam':
        if (!canFire) break;
        P.megaCharge = 0;
        P.megaSlot = slot;
        g.sfx.play('charge');
        break;
      case 'shield':
        if (P.megaCharge >= 0) break;
        P.cooldowns.shield = S.shield.cooldown;
        P.shieldUp = S.shield.hold;
        P.shieldPerfect = S.shield.perfect;
        spawnShieldFlash(g);
        g.sfx.play('lock', 0.6);
        break;
      case 'overload':
        P.cooldowns.overload = S.overload.cooldown;
        P.overload = S.overload.duration;
        P.heat = 0;
        P.overheat = 0;
        g.hud.showBanner(t('OVERLOAD'), 1200);
        g.fx.flash(0.35, 0.4);
        g.sfx.play('waveclear', 0.8);
        break;
    }
  }

  // ---- mega-beam: hold to charge, fires when full, releasing early cancels ----
  if (P.megaCharge >= 0) {
    if (!g.input.down(g.bindings.slotAction(P.megaSlot))) {
      P.megaCharge = -1;
      g.sfx.stop('charge');
    } else {
      P.megaCharge += dt;
      if (P.megaCharge >= S.megabeam.charge) {
        P.megaCharge = -1;
        P.cooldowns.megabeam = S.megabeam.cooldown;
        fireMegaBeam(g);
      }
    }
  }

  // ---- missile volley: staggered launch ----
  if (volley) {
    volley.timer -= dt;
    while (volley.left > 0 && volley.timer <= 0) {
      fireMissile(g, S.missiles.count - volley.left, volley.targets);
      volley.left -= 1;
      volley.timer += 0.06;
    }
    if (volley.left <= 0) volley = null;
  }

  // ---- drones: orbit the suit and fire at the lock (or the nearest target) ----
  if (drones.length > 0) {
    P.dronesTime -= dt;
    const pos = playerPos(g);
    const t = performance.now() / 1000;
    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      const a = t * 1.7 + (i / drones.length) * Math.PI * 2;
      const target = new THREE.Vector3(pos.x + Math.cos(a) * 3.4, pos.y + 2.6 + Math.sin(t * 2.3 + i) * 0.4, pos.z + Math.sin(a) * 3.4);
      d.mesh.position.lerp(target, 1 - Math.exp(-10 * dt));
      d.fire -= dt;
      const tgt = P.lock >= 0 && hasComponent(g.world, Hittable, P.lock) ? P.lock : nearestHittable(g, pos, S.drones.range);
      if (tgt >= 0) {
        const aim = aimPoint(tgt);
        d.mesh.lookAt(aim);
        if (d.fire <= 0 && aim.distanceTo(pos) - Hittable.radius[tgt] < S.drones.range) {
          d.fire = S.drones.fireInterval;
          const dir = aim.clone().sub(d.mesh.position).normalize();
          spawnProjectile(g, d.mesh.position.clone(), dir, {
            speed: 190, damage: S.drones.damage, range: 240, splash: 0, fromPlayer: true, kind: 'beam', color: 0x66ffe0, scale: 0.6,
          });
          g.sfx.play('rifle', 0.12);
        }
      }
    }
    if (P.dronesTime <= 0) {
      for (const d of drones) g.scene.scene.remove(d.mesh);
      drones.length = 0;
    }
  }
}
