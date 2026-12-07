// ECLIPSE, the Rival: not a fortress, a duelist. A black suit on your own
// frame, twice your size and faster than you.
//   1 Duel     circles, rifle bursts, telegraphed saber lunges
//   2 Shadow   blinks behind you, throws crescent waves off the blade
//   3 Mirror   splits into decoys and chains its lunges
// It has no weak point to shoot. Perfect-deflect a lunge to stagger it (or
// dash through and punish the recovery).
import * as THREE from 'three/webgpu';
import { t as tr } from '../i18n';
import { Transform, Velocity, type DamageTypeId } from '../components';
import { damagePlayer, spawnProjectile } from '../systems/combat';
import { spawnBeamFlash, spawnExplosion, spawnHitSpark } from '../systems/render';
import { SuitRig, type RigInput } from '../player/SuitRig';
import { ECLIPSE_SKIN } from '../player/suits';
import type { BossLike, Game } from '../game/types';
import { BossBase, type Hints, type Part } from './BossBase';

export const ECLIPSE = {
  hp: 36000,
  marks: [0.66, 0.33] as [number, number],
  scale: 2.3,
  speed: 19,
  preferDist: 40,
  burst: { interval: 2.8, shots: 3, damage: 9, speed: 95 },
  lunge: { interval: 7, telegraph: 0.9, speed: 88, damage: 65, reach: 4.6, recover: 1.1, deflectDamage: 900, stagger: 3.6 },
  crescent: { interval: 9, telegraph: 0.7, count: 3, damage: 28, speed: 44 },
  blink: { interval: 11, gone: 0.7 },
  mirror: { interval: 24, count: 2, life: 15, hp: 120, damage: 6 },
  dodge: { cooldown: 3 },
  mult: { body: 1, staggered: 2.2, recovering: 1.4, lunging: 0.5 },
};

interface Decoy {
  rig: SuitRig;
  part: Part;
  angle: number;
  life: number;
  fire: number;
  pos: THREE.Vector3;
}

const IDLE: RigInput = {
  speed: 0, forward: 0, right: 0, boosting: false, dashing: false, airborne: false, thrusting: false, vy: 0,
  saber: -1, saberCombo: 0, charge: -1, shield: false, aiming: true,
};

export class Eclipse extends BossBase {
  readonly name = 'ECLIPSE';
  protected marks = ECLIPSE.marks;

  private rig = new SuitRig(ECLIPSE_SKIN);
  private strafe = 1;
  private strafeTimer = 3;
  private burstTimer = 2;
  private burstLeft = 0;
  private burstGap = 0;
  private lungeTimer = 4;
  private crescentTimer = 5;
  private blinkTimer = 6;
  private mirrorTimer = 0;
  private dodgeTimer = 0;
  private dodge = 0;
  private dodgeDir = 1;
  private lungeDir = new THREE.Vector3();
  private lungeLen = 0;
  private lungeGone = 0;
  private lungeHit = false;
  private lungeTele = 0;
  private chain = 0;
  private line: THREE.Mesh;
  private decoys: Decoy[] = [];
  private move = new THREE.Vector3();
  private swing = -1;
  private tmp = new THREE.Vector3();

  constructor(g: Game) {
    super(g, ECLIPSE.hp);
    this.rig.root.scale.setScalar(ECLIPSE.scale);
    this.root.add(this.rig.root);
    this.pos.set(0, 0, -60);
    this.yaw = 0;
    this.addPart('body', 0, 3.4, 0, (out) => out.copy(this.rig.root.position).setY(this.rig.root.position.y + 1));

    const geo = new THREE.PlaneGeometry(3.2, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    this.line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.4, 0.2, 0.25), transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.line.renderOrder = 5;
    this.line.visible = false;
    g.scene.scene.add(this.line);
    this.place(0, IDLE);
  }

  // ---------- BossBase ----------

  get exposed(): boolean {
    return this.action === 'stagger';
  }

  protected hidden(part: Part): boolean {
    return part.kind === 'body' && this.action === 'gone';
  }

  lockTargets(): number[] {
    // decoys and the real one are indistinguishable to the lock
    return [...this.parts.values()].filter((p) => !this.hidden(p)).map((p) => p.eid).sort((a, b) => a - b);
  }

  protected multiplier(part: Part, _kind: DamageTypeId): number {
    if (part.kind === 'decoy') return 1;
    const M = ECLIPSE.mult;
    if (this.action === 'stagger') return M.staggered;
    if (this.action === 'recover') return M.recovering;
    if (this.action === 'lunge') return M.lunging;
    return M.body;
  }

  protected share(part: Part): number {
    return part.kind === 'decoy' ? 0 : 0.5;
  }

  protected partLabel(): string {
    return this.action === 'stagger' ? tr('ECLIPSE — STAGGERED') : tr('ECLIPSE');
  }

  protected status(): string {
    if (this.action === 'stagger') return tr('STAGGERED — STRIKE NOW');
    if (this.action === 'lungeWarn' || this.action === 'lunge') return tr('SABER LUNGE — DEFLECT OR DASH');
    if (this.action === 'crescentWarn') return tr('CRESCENT WAVES');
    return [tr('PHASE 1 — DUEL'), tr('PHASE 2 — SHADOW'), tr('PHASE 3 — MIRROR')][this.phase - 1];
  }

  protected center(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.rig.root.position);
  }

  protected onBreak(part: Part, pos: THREE.Vector3): void {
    const i = this.decoys.findIndex((d) => d.part === part);
    if (i < 0) return;
    this.popDecoy(i, pos);
    this.g.hud.showTaunt(tr('A decoy!'), 1200);
  }

  protected onPhase(n: number): void {
    const g = this.g;
    if (n === 2) {
      this.blinkTimer = 2;
      g.hud.showWarning(tr('ECLIPSE: LIMITER OFF'), 3000);
      g.hud.showTaunt(tr('"You can keep up. Good."'), 4000);
    } else {
      this.mirrorTimer = 1;
      g.hud.showWarning(tr('MIRROR SYSTEM ACTIVE'), 3000);
      g.hud.showTaunt(tr('"Which one of me do you shoot?"'), 4000);
    }
    g.sfx.play('alarm');
  }

  protected onDeath(): void {
    this.line.visible = false;
    for (let i = this.decoys.length - 1; i >= 0; i--) this.popDecoy(i, this.decoys[i].pos, false);
  }

  protected hints(): Hints {
    const L = ECLIPSE.lunge;
    const P = this.player(this.tmp);
    const dist = Math.hypot(P.x - this.pos.x, P.z - this.pos.z);
    let deflectIn: number | undefined;
    if (this.action === 'lungeWarn') deflectIn = this.lungeTele - this.actionTime + dist / L.speed;
    else if (this.action === 'lunge' && !this.lungeHit) deflectIn = dist / L.speed;
    return { deflectIn, aim: this.find('body')?.eid, prefer: this.action === 'stagger' || this.action === 'recover' ? 14 : 36 };
  }

  protected extra(): Record<string, unknown> {
    return { decoys: this.decoys.length, chain: this.chain, lungeIn: this.lungeTimer };
  }

  // ---------- behaviour ----------

  protected tick(dt: number): void {
    const g = this.g;
    const S = ECLIPSE;
    const tele = g.difficulty.telegraph;
    const P = this.player(new THREE.Vector3());
    const e = g.player.eid;
    const to = new THREE.Vector3(P.x - this.pos.x, 0, P.z - this.pos.z);
    const dist = to.length();
    to.divideScalar(dist || 1);
    const fast = 1 + (this.phase - 1) * 0.18;
    const input: RigInput = { ...IDLE };
    this.move.set(0, 0, 0);
    this.updateDecoys(dt, P);

    if (!this.dead && this.action === 'idle') {
      this.lungeTimer -= dt;
      this.crescentTimer -= dt;
      this.blinkTimer -= dt;
      this.mirrorTimer -= dt;
      this.dodgeTimer -= dt;
      if (this.phase === 3 && this.mirrorTimer <= 0 && this.decoys.length === 0) {
        this.mirrorTimer = S.mirror.interval;
        this.split();
      } else if (this.phase >= 2 && this.blinkTimer <= 0) {
        this.blinkTimer = S.blink.interval / fast;
        this.flashAt(this.rig.root.position);
        this.setAction('gone');
        g.sfx.play('boost', 0.9);
      } else if (this.lungeTimer <= 0 && dist < 90) {
        this.lungeTimer = S.lunge.interval / fast;
        this.chain = this.phase === 3 ? 2 : 0;
        this.startLunge(S.lunge.telegraph * tele);
      } else if (this.phase >= 2 && this.crescentTimer <= 0) {
        this.crescentTimer = S.crescent.interval / fast;
        this.setAction('crescentWarn');
        g.sfx.play('bossCharge', 0.5);
      } else if (g.player.megaCharge > 0.5 && this.dodgeTimer <= 0) {
        // it will not stand in front of a charging mega-beam
        this.dodgeTimer = S.dodge.cooldown;
        this.dodge = 0.28;
        this.dodgeDir = Math.random() < 0.5 ? -1 : 1;
        g.sfx.play('boost', 0.6);
      }
    }

    switch (this.action) {
      case 'idle': {
        // circle the player at range, firing bursts
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) {
          this.strafeTimer = 2.5 + Math.random() * 3;
          this.strafe = -this.strafe;
        }
        const side = new THREE.Vector3(to.z, 0, -to.x).multiplyScalar(this.strafe);
        const radial = dist > S.preferDist + 6 ? 1 : dist < S.preferDist - 8 ? -0.8 : 0;
        this.move.copy(side).addScaledVector(to, radial).normalize().multiplyScalar(S.speed * fast);
        if (this.dodge > 0) {
          this.dodge -= dt;
          this.move.set(to.z, 0, -to.x).multiplyScalar(this.dodgeDir * 70);
          input.dashing = true;
        }
        // it plants its feet to shoot: that is the window to hit it
        if (this.burstLeft > 0 && this.dodge <= 0) this.move.set(0, 0, 0);
        this.face(to, dt, 8);
        this.burstTimer -= dt;
        if (this.burstTimer <= 0) {
          this.burstTimer = S.burst.interval / fast;
          this.burstLeft = S.burst.shots + (this.phase - 1);
          this.burstGap = 0.45;
        }
        this.burstGap -= dt;
        if (this.burstLeft > 0 && this.burstGap <= 0) {
          this.burstGap = 0.2;
          this.burstLeft -= 1;
          this.shoot(this.rig.muzzle(new THREE.Vector3()), P, e, S.burst.damage, S.burst.speed, 0xff3040, 1.6);
          this.rig.kick(0.7);
          g.sfx.play('rifle', 0.3);
        }
        break;
      }
      case 'lungeWarn': {
        // blade out, line on the ground; the line follows you until the last moment
        const k = this.actionTime / this.lungeTele;
        if (k < 0.72) {
          this.lungeDir.copy(to);
          this.lungeLen = dist + 16;
        }
        this.face(this.lungeDir, dt, 14);
        this.line.visible = true;
        this.line.position.set(this.pos.x, this.pos.y + 0.6, this.pos.z);
        this.line.rotation.y = Math.atan2(this.lungeDir.x, this.lungeDir.z);
        this.line.scale.set(1, 1, this.lungeLen);
        (this.line.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.5 * k * (0.6 + 0.4 * Math.sin(this.actionTime * 30));
        input.saber = 0.02;
        input.saberCombo = 2;
        if (this.actionTime >= this.lungeTele) {
          this.line.visible = false;
          this.lungeGone = 0;
          this.lungeHit = false;
          this.setAction('lunge');
          g.sfx.play('saber');
          g.sfx.play('boost', 0.8);
        }
        break;
      }
      case 'lunge': {
        const step = S.lunge.speed * dt;
        const from = this.rig.root.position.clone();
        this.move.copy(this.lungeDir).multiplyScalar(S.lunge.speed);
        this.lungeGone += step;
        input.dashing = true;
        input.forward = 1;
        input.saber = Math.min(1, this.lungeGone / this.lungeLen);
        input.saberCombo = 0;
        if (!this.lungeHit && dist < S.lunge.reach) this.lungeConnect(P);
        if (this.action === 'lunge' && this.lungeGone >= this.lungeLen) {
          spawnBeamFlash(g, from, this.rig.root.position.clone(), 0.9, 0xff2a3a, 0.3);
          if (this.chain > 0) {
            this.chain -= 1;
            this.startLunge(0.5 * tele);
          } else {
            this.setAction('recover');
          }
        }
        break;
      }
      case 'recover':
        this.face(to, dt, 3);
        if (this.actionTime >= S.lunge.recover / fast) this.setAction('idle');
        break;
      case 'crescentWarn': {
        this.face(to, dt, 10);
        const w = S.crescent.telegraph * tele;
        input.saber = Math.min(0.3, this.actionTime / w * 0.3);
        input.saberCombo = 1;
        if (this.actionTime >= w) {
          this.crescents(to);
          this.swing = 0.3;
          this.setAction('idle');
        }
        break;
      }
      case 'gone': {
        if (this.actionTime >= S.blink.gone) {
          // reappear behind the player and strike
          const back = Transform.rotY[e] + Math.PI;
          this.pos.x = P.x + Math.sin(back) * 15;
          this.pos.z = P.z + Math.cos(back) * 15;
          this.flashAt(new THREE.Vector3(this.pos.x, this.ground(this.pos.x, this.pos.z) + 4, this.pos.z));
          g.hud.showWarning(tr('BEHIND YOU'), 900);
          this.chain = 0;
          this.startLunge(0.62 * tele);
        }
        break;
      }
      case 'stagger':
        if (this.actionTime >= S.lunge.stagger) this.setAction('idle');
        break;
      default:
        break;
    }
    if (this.action !== 'lungeWarn') this.line.visible = false;

    // swing follow-through after a crescent
    if (this.swing >= 0) {
      this.swing += dt * 2.6;
      input.saber = Math.min(1, this.swing);
      input.saberCombo = 1;
      if (this.swing >= 1) this.swing = -1;
    }

    // ---- move, stay on the apron ----
    this.pos.addScaledVector(this.move, dt);
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 150) {
      this.pos.x *= 150 / r;
      this.pos.z *= 150 / r;
    }
    const sp = this.move.length();
    input.speed = sp;
    if (sp > 0.1 && this.action === 'idle') {
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      input.forward = (this.move.x * fx + this.move.z * fz) / sp;
      input.right = (this.move.x * fz - this.move.z * fx) / sp;
      input.boosting = true;
    }
    this.place(dt, input);
  }

  private place(dt: number, input: RigInput): void {
    const root = this.rig.root;
    const kneel = this.action === 'stagger' || this.dead ? 1 : 0;
    this.pos.y = this.ground(this.pos.x, this.pos.z);
    root.position.set(this.pos.x, this.pos.y + 1.8 * ECLIPSE.scale - kneel * 1.6, this.pos.z);
    root.rotation.set(kneel * 0.5, this.yaw, 0, 'YXZ');
    root.visible = this.action !== 'gone';
    this.rig.update(dt, input);
  }

  private face(dir: THREE.Vector3, dt: number, rate: number): void {
    let d = Math.atan2(dir.x, dir.z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * rate);
  }

  private flashAt(p: THREE.Vector3): void {
    spawnHitSpark(this.g, p.clone());
    spawnExplosion(this.g, p.clone(), 0.9);
  }

  private startLunge(telegraph: number): void {
    this.lungeTele = telegraph;
    this.setAction('lungeWarn');
    this.g.sfx.play('lock', 0.9);
  }

  private lungeConnect(P: THREE.Vector3): void {
    const g = this.g;
    const L = ECLIPSE.lunge;
    this.lungeHit = true;
    if (g.player.shieldPerfect > 0) {
      // parried: the blade is turned and it is wide open
      const dmg = L.deflectDamage * g.difficulty.playerDamage;
      const at = this.rig.root.position.clone();
      spawnHitSpark(g, at);
      g.fx.damageNumber(at, dmg, true);
      g.player.damageDealt += dmg;
      g.fx.hitStop(4);
      g.fx.flash(0.3, 0.25);
      g.hud.showBanner(tr('PERFECT DEFLECT'), 1600);
      g.sfx.play('explosion', 0.7);
      this.chain = 0;
      this.setAction('stagger');
      this.hurt(dmg);
      return;
    }
    if (g.player.iframes > 0) return; // dashed through it
    damagePlayer(g, L.damage);
    const body = g.bodies.get(g.player.eid);
    body?.applyImpulse({ x: this.lungeDir.x * 18, y: 14, z: this.lungeDir.z * 18 }, true);
    spawnHitSpark(g, P.clone());
  }

  private shoot(origin: THREE.Vector3, P: THREE.Vector3, e: number, damage: number, speed: number, color: number, scale: number): void {
    const lead = origin.distanceTo(P) / speed;
    const target = new THREE.Vector3(
      P.x + Velocity.x[e] * lead * 0.7 + (Math.random() - 0.5) * 2.5,
      P.y + 0.4,
      P.z + Velocity.z[e] * lead * 0.7 + (Math.random() - 0.5) * 2.5,
    );
    spawnProjectile(this.g, origin, target.sub(origin).normalize(), { speed, damage, range: 300, splash: 0, fromPlayer: false, kind: 'beam', color, scale });
  }

  private crescents(to: THREE.Vector3): void {
    const g = this.g;
    const C = ECLIPSE.crescent;
    const n = C.count + (this.phase === 3 ? 2 : 0);
    const base = Math.atan2(to.x, to.z);
    const origin = this.rig.root.position.clone();
    origin.y = this.pos.y + 1.6;
    for (let i = 0; i < n; i++) {
      const a = base + (i - (n - 1) / 2) * 0.2;
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      spawnProjectile(g, origin.clone().addScaledVector(dir, 5), dir, {
        speed: C.speed, damage: C.damage, range: 220, splash: 0, fromPlayer: false, kind: 'beam', color: 0xff2060, scale: 5,
      });
    }
    g.sfx.play('saber');
    g.sfx.play('megabeam', 0.35);
  }

  // ---------- decoys ----------

  private split(): void {
    const g = this.g;
    const M = ECLIPSE.mirror;
    this.flashAt(this.rig.root.position);
    for (let i = 0; i < M.count; i++) {
      const rig = new SuitRig(ECLIPSE_SKIN);
      rig.root.scale.setScalar(ECLIPSE.scale);
      this.root.add(rig.root);
      const pos = this.pos.clone();
      const part = this.addPart('decoy', i, 3.4, M.hp, (out) => out.copy(rig.root.position).setY(rig.root.position.y + 1));
      this.decoys.push({ rig, part, angle: Math.random() * Math.PI * 2, life: M.life, fire: 1 + i, pos });
    }
    g.sfx.play('boost');
    g.hud.showWarning(tr('MIRROR SYSTEM ACTIVE'), 1800);
  }

  private popDecoy(i: number, at: THREE.Vector3, fx = true): void {
    const d = this.decoys[i];
    this.root.remove(d.rig.root);
    if (this.parts.has(d.part.eid)) this.removePart(d.part);
    this.decoys.splice(i, 1);
    if (fx) this.flashAt(at);
  }

  private updateDecoys(dt: number, P: THREE.Vector3): void {
    const g = this.g;
    const e = g.player.eid;
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.popDecoy(i, d.rig.root.position);
        continue;
      }
      // orbit the player like the real one
      d.angle += dt * 0.45 * (i % 2 === 0 ? 1 : -1);
      const tx = P.x + Math.cos(d.angle) * ECLIPSE.preferDist;
      const tz = P.z + Math.sin(d.angle) * ECLIPSE.preferDist;
      const dx = tx - d.pos.x;
      const dz = tz - d.pos.z;
      const far = Math.hypot(dx, dz) || 1;
      const sp = Math.min(ECLIPSE.speed * 1.2, far * 3);
      d.pos.x += (dx / far) * sp * dt;
      d.pos.z += (dz / far) * sp * dt;
      d.pos.y = this.ground(d.pos.x, d.pos.z);
      const yaw = Math.atan2(P.x - d.pos.x, P.z - d.pos.z);
      d.rig.root.position.set(d.pos.x, d.pos.y + 1.8 * ECLIPSE.scale, d.pos.z);
      d.rig.root.rotation.set(0, yaw, 0);
      d.rig.update(dt, { ...IDLE, speed: sp, right: 1, boosting: true });
      d.fire -= dt;
      if (d.fire <= 0) {
        d.fire = 2.2;
        this.shoot(d.rig.muzzle(new THREE.Vector3()), P, e, ECLIPSE.mirror.damage, ECLIPSE.burst.speed, 0xff3040, 1.6);
      }
    }
  }

  dispose(): void {
    this.g.scene.scene.remove(this.line);
    super.dispose();
  }
}

export function createEclipse(g: Game): BossLike {
  return new Eclipse(g);
}
