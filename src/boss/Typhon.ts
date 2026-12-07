// TYPHON, the Walking Fortress: a four-legged mobile armor about 15x the
// player's height. Three phases:
//   1 Siege        turret volleys, telegraphed mega-beam sweeps
//   2 Barrier      beam-proof barrier until both generators break, drones, stomps
//   3 Exposed core shell open, speeds up, full-screen charged shot
// Weak points: core (x2 when exposed), turrets, knee plates (break two for a
// knockdown), barrier generators. All numbers come from CONST.boss.typhon.
import { t as tr } from '../i18n';
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity, hasComponent, removeEntity } from 'bitecs';
import { float, normalView, positionViewDirection, uniform, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DamageType, EnemyKind, Hittable, Transform, Velocity, type DamageTypeId } from '../components';
import { CONST } from '../game/constants';
import { spawnEnemy } from '../game/spawn';
import { clearance } from '../systems/movement';
import { damagePlayer, lastStaticHandle, spawnProjectile, staticHit } from '../systems/combat';
import { spawnBeamFlash, spawnExplosion, spawnHitSpark } from '../systems/render';
import type { BossLike, Game } from '../game/types';

const L1 = 16; // upper leg
const L2 = 36; // lower leg
const HIP_R = 12;
const FOOT_R = 30;
const BODY_H = 30;
const UP = new THREE.Vector3(0, 1, 0);

let template: THREE.Object3D | null = null;

export async function loadTyphon(): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync('/assets/models/typhon.glb');
  template = gltf.scene;
}

type PartKind = 'core' | 'hull' | 'turret' | 'knee' | 'gen';
interface PartRec {
  eid: number;
  kind: PartKind;
  index: number;
  node: THREE.Object3D | null;
  hp: number;
  radius: number;
}

interface Leg {
  angle: number; // around the body, three.js convention (x = cos, z = -sin)
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  knee: THREE.Object3D;
  foot: THREE.Object3D;
  planted: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number; // 0..1 while stepping, -1 planted
  kneePos: THREE.Vector3;
  footBody: RAPIER.RigidBody;
  shinBody: RAPIER.RigidBody;
}

interface Turret {
  node: THREE.Object3D;
  alive: boolean;
  burst: number;
  timer: number;
  yaw: number;
}

type Action = 'idle' | 'sweepWarn' | 'sweep' | 'stompWarn' | 'chargeWarn' | 'knockdown' | 'stagger' | 'dying';

function strip(length: number, width: number, color: THREE.Color, opacity: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2).translate(0, 0, length / 2);
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.visible = false;
  return mesh;
}

export class Typhon implements BossLike {
  readonly name = 'TYPHON';
  hp: number;
  readonly hpMax: number;
  phase = 1;
  dead = false;

  private g: Game;
  private S = CONST.boss.typhon;
  private root: THREE.Object3D;
  private body: THREE.Object3D;
  private coreNode: THREE.Object3D;
  private shells: THREE.Object3D[];
  private coreMats: THREE.MeshStandardMaterial[] = [];
  private legs: Leg[] = [];
  private turrets: Turret[] = [];
  private genNodes: THREE.Object3D[] = [];
  private parts = new Map<number, PartRec>();
  private pos = new THREE.Vector3(0, 0, -78);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private height = BODY_H;
  private heightTarget = BODY_H;
  private pitch = 0;
  private shellOpen = 0;
  private action: Action = 'idle';
  private actionTime = 0;
  private exposeTimer = 0;
  private barrierUp = false;
  private gensAlive = 2;
  private kneesBroken = 0;
  private volleyTimer = 4;
  private volleyHalf = 0;
  private sweepTimer = 9;
  private stompTimer = 6;
  private chargedTimer = 14;
  // sweep state
  private sweepFrom = 0;
  private sweepTo = 0;
  private sweepAngle = 0;
  private sweepHit = false;
  private scorchTimer = 0;
  // stomp ring
  private ringRadius = -1;
  private ringHit = false;
  private ringCenter = new THREE.Vector3();
  private chargeSoundPlayed = false;
  private deathBurst = 0;

  private warnA: THREE.Mesh;
  private warnB: THREE.Mesh;
  private beam: THREE.Group;
  private ring: THREE.Mesh;
  private barrier: THREE.Mesh;
  private barrierPulse = uniform(0);
  private tmp = new THREE.Vector3();
  private m4 = new THREE.Matrix4();

  constructor(g: Game) {
    if (!template) throw new Error('loadTyphon() must finish before creating the boss');
    this.g = g;
    this.hpMax = this.S.hp;
    this.hp = this.hpMax;
    this.root = template.clone(true);
    this.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    g.scene.scene.add(this.root);
    const node = (name: string): THREE.Object3D => {
      const n = this.root.getObjectByName(name);
      if (!n) throw new Error(`typhon.glb is missing "${name}"`);
      return n;
    };
    this.body = node('body');
    this.coreNode = node('core');
    this.shells = [node('shell_L'), node('shell_R')];
    // private copies of the glowing core material so its brightness can be driven
    this.coreNode.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = mats.map((m) => {
        if (m.name !== 'core') return m;
        const c = (m as THREE.MeshStandardMaterial).clone();
        this.coreMats.push(c);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0];
    });

    this.pos.y = g.arena!.groundHeight(this.pos.x, this.pos.z);
    this.yaw = 0; // facing +z, toward the player spawn

    // ---- legs ----
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI / 4 + (i * Math.PI) / 2;
      const planted = this.homeFoot(angle, new THREE.Vector3());
      const kin = () => g.phys.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      const footBody = kin();
      g.phys.createCollider(RAPIER.ColliderDesc.cylinder(2.2, 5.2), footBody);
      const shinBody = kin();
      g.phys.createCollider(RAPIER.ColliderDesc.capsule(L2 / 2 - 3, 2.6), shinBody);
      this.legs.push({
        angle,
        upper: node(`leg_${i}_upper`),
        lower: node(`leg_${i}_lower`),
        knee: node(`knee_${i}`),
        foot: node(`foot_${i}`),
        planted,
        from: planted.clone(),
        to: planted.clone(),
        t: -1,
        kneePos: new THREE.Vector3(),
        footBody,
        shinBody,
      });
    }

    // ---- hittable parts ----
    this.addPart('core', 0, this.coreNode, 5.2, 0);
    this.addPart('hull', 0, this.body, 13.5, 0);
    for (let i = 0; i < 6; i++) {
      const n = node(`turret_${i}`);
      this.turrets.push({ node: n, alive: true, burst: 0, timer: 0, yaw: 0 });
      this.addPart('turret', i, n, 3.0, this.S.turret.hp);
    }
    for (let i = 0; i < 4; i++) this.addPart('knee', i, null, 3.6, this.S.knee.hp);
    for (let i = 0; i < 2; i++) {
      this.genNodes.push(node(`gen_${i}`));
      this.addPart('gen', i, this.genNodes[i], 3.4, this.S.generator.hp);
    }

    // ---- attack visuals ----
    const red = new THREE.Color(3.2, 0.25, 0.12);
    this.warnA = strip(this.S.sweep.length, this.S.sweep.width, red, 0.5);
    this.warnB = strip(this.S.sweep.length, this.S.sweep.width, red, 0.16);
    this.beam = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.2, 0.9) });
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.5, 0.5, 0.2), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.beam.add(new THREE.Mesh(cyl, beamMat), new THREE.Mesh(cyl, glowMat), new THREE.Mesh(cyl, beamMat), new THREE.Mesh(cyl, glowMat));
    this.beam.visible = false;
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.035, 6, 72).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.ring.visible = false;

    const shellMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const fresnel = float(1).sub(normalView.dot(positionViewDirection).abs());
    shellMat.colorNode = vec3(0.25, 0.95, 1.6).mul(this.barrierPulse.mul(2.5).add(1));
    shellMat.opacityNode = fresnel.mul(fresnel).mul(0.75).add(0.05).add(this.barrierPulse.mul(0.25));
    this.barrier = new THREE.Mesh(new THREE.SphereGeometry(23, 40, 20), shellMat);
    this.barrier.position.set(0, 3, 0);
    this.barrier.visible = false;
    this.barrier.castShadow = false;
    this.body.add(this.barrier);
    g.scene.scene.add(this.warnA, this.warnB, this.beam, this.ring);

    this.pose(0);
  }

  // ---------- BossLike ----------

  owns(eid: number): boolean {
    return this.parts.has(eid);
  }

  label(eid: number): string {
    const p = this.parts.get(eid);
    if (!p) return '';
    if (p.kind === 'core') return this.exposed ? tr('CORE — EXPOSED') : tr('CORE — SHELLED');
    if (p.kind === 'turret') return tr('TURRET {n}', { n: p.index + 1 });
    if (p.kind === 'knee') return tr('KNEE PLATE {n}', { n: p.index + 1 });
    if (p.kind === 'gen') return tr('BARRIER GENERATOR {n}', { n: p.index + 1 });
    return tr('HULL');
  }

  lockTargets(): number[] {
    const order: PartKind[] = this.barrierUp ? ['gen', 'knee', 'turret', 'core'] : ['core', 'turret', 'knee', 'gen'];
    const list: number[] = [];
    for (const kind of order) {
      if (kind === 'gen' && this.phase !== 2) continue;
      for (const p of this.parts.values()) if (p.kind === kind) list.push(p.eid);
    }
    return list;
  }

  get exposed(): boolean {
    return this.phase === 3 || this.exposeTimer > 0 || this.action === 'knockdown' || this.action === 'stagger';
  }

  damagePart(eid: number, dmg: number, kind: DamageTypeId, pos: THREE.Vector3): number {
    const part = this.parts.get(eid);
    if (!part || this.dead) return 0;
    const M = this.S.mult;
    if (this.barrierUp && kind === DamageType.Beam) {
      this.barrierPulse.value = 1;
      return 0;
    }
    let mult = 1;
    if (part.kind === 'core') mult = this.exposed ? M.coreExposed : M.coreShelled;
    else if (part.kind === 'hull') mult = M.hull;
    else if (part.kind === 'gen' && this.phase !== 2) mult = M.hull;
    else if (kind === DamageType.Explosive && (part.kind === 'knee' || part.kind === 'turret')) mult = M.explosiveVsPlate;
    const dealt = dmg * mult;
    const breakable = part.kind === 'turret' || part.kind === 'knee' || (part.kind === 'gen' && this.phase === 2);
    if (breakable) {
      part.hp -= dealt;
      this.hp -= dealt * M.partToBoss;
      if (part.hp <= 0) this.breakPart(part, pos);
    } else {
      this.hp -= dealt;
    }
    if (this.hp <= 0) this.die();
    return dealt;
  }

  debug(): Record<string, unknown> {
    const count = (k: PartKind) => [...this.parts.values()].filter((p) => p.kind === k).length;
    return {
      hp: this.hp, hpMax: this.hpMax, phase: this.phase, dead: this.dead, action: this.action, actionTime: this.actionTime,
      x: this.pos.x, z: this.pos.z, yaw: this.yaw, height: this.height, exposed: this.exposed, barrierUp: this.barrierUp,
      shellOpen: this.shellOpen, turrets: count('turret'), knees: count('knee'), gens: count('gen'), kneesBroken: this.kneesBroken,
      sweepAngle: this.sweepAngle, sweepIn: this.sweepTimer, stompIn: this.stompTimer, chargedIn: this.chargedTimer,
      ringRadius: this.ringRadius,
      parts: [...this.parts.values()].map((p) => ({ eid: p.eid, kind: p.kind, index: p.index, hp: p.hp })),
      feet: this.legs.map((l) => ({ x: l.planted.x, y: l.planted.y, z: l.planted.z, stepping: l.t >= 0 })),
    };
  }

  dispose(): void {
    const scene = this.g.scene.scene;
    scene.remove(this.root, this.warnA, this.warnB, this.beam, this.ring);
    this.g.sfx.stop('bossCharge');
    this.g.sfx.stop('barrier');
    this.g.hud.setBoss(null);
  }

  // ---------- parts ----------

  private addPart(kind: PartKind, index: number, node: THREE.Object3D | null, radius: number, hp: number): void {
    const g = this.g;
    const eid = addEntity(g.world);
    addComponent(g.world, Transform, eid);
    addComponent(g.world, Hittable, eid);
    Hittable.radius[eid] = radius;
    Hittable.yOff[eid] = 0;
    this.parts.set(eid, { eid, kind, index, node, hp, radius });
  }

  private removePart(part: PartRec): void {
    this.parts.delete(part.eid);
    if (hasComponent(this.g.world, Hittable, part.eid)) removeEntity(this.g.world, part.eid);
    if (this.g.player.lock === part.eid) this.g.player.lock = -1;
  }

  private partPos(part: PartRec, out: THREE.Vector3): THREE.Vector3 {
    if (part.kind === 'knee') {
      const leg = this.legs[part.index];
      return out.set(Math.cos(leg.angle + this.yaw), 0, -Math.sin(leg.angle + this.yaw)).multiplyScalar(3.2).add(leg.kneePos);
    }
    if (part.kind === 'hull') return this.body.getWorldPosition(out).add(this.tmp.set(0, 1, 0));
    out.setFromMatrixPosition(part.node!.matrixWorld);
    if (part.kind === 'turret') out.y += 1.6;
    return out;
  }

  private breakPart(part: PartRec, pos: THREE.Vector3): void {
    const g = this.g;
    spawnExplosion(g, pos.clone(), part.kind === 'knee' ? 2.6 : 2.0);
    g.sfx.play('explosion');
    g.sfx.play('groan', 0.7);
    g.fx.shake(0.35);
    if (part.kind === 'turret') {
      this.turrets[part.index].alive = false;
      part.node!.visible = false;
      this.hp -= this.S.turret.breakDamage;
    } else if (part.kind === 'knee') {
      this.legs[part.index].knee.visible = false;
      this.kneesBroken += 1;
      if (this.kneesBroken >= this.S.knee.toKnockdown && this.action !== 'knockdown' && this.action !== 'dying') {
        this.setAction('knockdown');
        this.heightTarget = 15;
        g.hud.showTaunt(tr("It's down! Hit the core!"), 3000);
        g.sfx.play('stomp');
        g.fx.shake(0.6);
      }
    } else if (part.kind === 'gen') {
      part.node!.visible = false;
      this.gensAlive -= 1;
      if (this.gensAlive <= 0 && this.barrierUp) this.dropBarrier(true);
    }
    this.removePart(part);
  }

  private dropBarrier(stagger: boolean): void {
    this.barrierUp = false;
    this.barrier.visible = false;
    this.g.sfx.stop('barrier');
    if (stagger) {
      this.setAction('stagger');
      this.g.hud.showTaunt(tr('Barrier down! Beam weapons are live!'), 3000);
      this.g.fx.flash(0.3, 0.3);
    }
  }

  // ---------- flow ----------

  private setAction(a: Action): void {
    this.action = a;
    this.actionTime = 0;
    this.beam.visible = false;
    this.warnA.visible = false;
    this.warnB.visible = false;
    this.chargeSoundPlayed = false;
    if (a !== 'chargeWarn') this.g.sfx.stop('bossCharge');
  }

  private enterPhase(n: number): void {
    const g = this.g;
    this.phase = n;
    if (n === 2) {
      this.barrierUp = this.gensAlive > 0;
      this.barrier.visible = this.barrierUp;
      g.sfx.loop('barrier', this.barrierUp, 0.45);
      this.stompTimer = 5;
      g.hud.showWarning(tr('BARRIER DETECTED'), 3000);
      g.hud.showTaunt(tr('Barrier detected, beam weapons ineffective!'), 4000);
      g.sfx.play('alarm');
      // escort drones launch from the deck
      const top = this.body.getWorldPosition(new THREE.Vector3());
      for (let i = 0; i < this.S.drones.count; i++) {
        const a = (i / this.S.drones.count) * Math.PI * 2;
        const eid = spawnEnemy(g, EnemyKind.Drone, new THREE.Vector3(top.x + Math.cos(a) * 16, top.y + 6, top.z + Math.sin(a) * 16));
        Velocity.y[eid] = 0;
      }
    } else if (n === 3) {
      if (this.barrierUp) this.dropBarrier(false);
      this.chargedTimer = 9;
      this.sweepTimer = Math.min(this.sweepTimer, 6);
      g.hud.showWarning(tr('CORE EXPOSED'), 3000);
      g.hud.showTaunt(tr('Core exposed! Everything you have!'), 4000);
      g.sfx.play('groan');
      g.fx.shake(0.5);
    }
  }

  private die(): void {
    if (this.dead) return;
    const g = this.g;
    this.hp = 0;
    this.dead = true;
    this.setAction('dying');
    if (this.barrierUp) this.dropBarrier(false);
    this.ring.visible = false;
    this.ringRadius = -1;
    for (const p of [...this.parts.values()]) this.removePart(p);
    g.player.lock = -1;
    this.heightTarget = 12;
    g.sfx.play('groan');
    g.hud.showBanner(tr('{name} DESTROYED', { name: this.name }), 4000);
  }

  private toPlayer(out: THREE.Vector3): THREE.Vector3 {
    const e = this.g.player.eid;
    return out.set(Transform.x[e] - this.pos.x, 0, Transform.z[e] - this.pos.z);
  }

  update(dt: number): void {
    const g = this.g;
    const S = this.S;
    const tele = g.difficulty.telegraph;
    this.actionTime += dt;
    this.barrierPulse.value = Math.max(0, this.barrierPulse.value - dt * 3);
    if (this.exposeTimer > 0) this.exposeTimer -= dt;

    if (!this.dead) {
      const frac = this.hp / this.hpMax;
      if (this.phase === 1 && frac <= S.phase2) this.enterPhase(2);
      if (this.phase === 2 && frac <= S.phase3) this.enterPhase(3);
    }
    const rage = this.phase === 3 ? 1 - Math.max(0, this.hp / this.hpMax) / S.phase3 : 0;

    const player = g.player.eid;
    const px = Transform.x[player];
    const pz = Transform.z[player];
    const to = this.toPlayer(new THREE.Vector3());
    const dist = to.length();
    const bearing = Math.atan2(to.x, to.z);

    // ---- pick the next attack ----
    if (this.action === 'idle') {
      this.sweepTimer -= dt;
      this.stompTimer -= dt;
      this.chargedTimer -= dt;
      if (this.phase === 3 && this.chargedTimer <= 0) {
        this.chargedTimer = S.charged.interval;
        this.setAction('chargeWarn');
        g.hud.showWarning(tr('CHARGED SHOT — TAKE COVER'), S.charged.telegraph * tele * 1000);
        g.sfx.play('alarm');
      } else if (this.phase !== 2 && this.sweepTimer <= 0) {
        this.sweepTimer = S.sweep.interval * (1 - rage * 0.3);
        const dir = Math.random() < 0.5 ? -1 : 1;
        const half = (S.sweep.arcDeg * Math.PI) / 360;
        this.sweepFrom = bearing - dir * half;
        this.sweepTo = bearing + dir * half;
        this.sweepAngle = this.sweepFrom;
        this.sweepHit = false;
        this.setAction('sweepWarn');
        g.sfx.play('bossCharge', 0.8);
      } else if (this.phase >= 2 && this.stompTimer <= 0 && dist < S.stomp.range * 0.8) {
        this.stompTimer = S.stomp.interval;
        this.setAction('stompWarn');
        g.sfx.play('groan', 0.5);
      }
    }

    // ---- run the current action ----
    let canWalk = true;
    switch (this.action) {
      case 'sweepWarn': {
        canWalk = false;
        this.placeStrip(this.warnA, this.sweepFrom, 0.35 + 0.3 * Math.sin(this.actionTime * 22));
        this.placeStrip(this.warnB, this.sweepTo, 0.14);
        if (this.actionTime >= S.sweep.telegraph * tele) {
          this.setAction('sweep');
          g.sfx.play('bossBeam');
        }
        break;
      }
      case 'sweep': {
        canWalk = false;
        const t = Math.min(1, this.actionTime / S.sweep.duration);
        this.sweepAngle = this.sweepFrom + (this.sweepTo - this.sweepFrom) * t;
        this.updateSweep(dt);
        g.fx.shake(0.06);
        if (t >= 1) {
          this.setAction('idle');
          this.exposeTimer = S.sweep.exposeTime;
          g.hud.showTaunt(tr('Vents are open — the core is exposed!'), 2500);
        }
        break;
      }
      case 'stompWarn': {
        canWalk = false;
        const w = S.stomp.telegraph * tele;
        this.heightTarget = BODY_H + 6;
        this.pitch = -0.1 * Math.min(1, this.actionTime / w);
        if (this.actionTime >= w) {
          this.pitch = 0.05;
          this.heightTarget = BODY_H;
          this.height = BODY_H - 5;
          this.ringRadius = 6;
          this.ringHit = false;
          this.ringCenter.copy(this.pos);
          g.sfx.play('stomp');
          g.fx.shake(Math.min(0.8, 50 / Math.max(20, dist)));
          g.arena?.blast(this.pos, 3.5);
          g.fx.impact(this.pos, 'stomp', 4);
          this.setAction('idle');
        }
        break;
      }
      case 'chargeWarn': {
        canWalk = false;
        const w = S.charged.telegraph * tele;
        if (!this.chargeSoundPlayed && w - this.actionTime <= 2) {
          this.chargeSoundPlayed = true;
          g.sfx.play('bossCharge');
        }
        if (this.actionTime >= w) {
          this.fireCharged();
          this.setAction('idle');
        }
        break;
      }
      case 'knockdown': {
        canWalk = false;
        this.pitch = 0.16;
        if (this.actionTime >= S.knee.knockdownTime) {
          // stand back up with fresh plates
          this.kneesBroken = 0;
          this.heightTarget = BODY_H;
          this.pitch = 0;
          for (let i = 0; i < 4; i++) {
            if (this.legs[i].knee.visible) continue;
            this.legs[i].knee.visible = true;
            this.addPart('knee', i, null, 3.6, S.knee.hp);
          }
          this.setAction('idle');
          g.sfx.play('groan', 0.6);
        }
        break;
      }
      case 'stagger':
        canWalk = false;
        if (this.actionTime >= S.generator.staggerTime) this.setAction('idle');
        break;
      case 'dying': {
        canWalk = false;
        this.pitch = Math.min(0.3, this.actionTime * 0.1);
        this.deathBurst -= dt;
        if (this.deathBurst <= 0 && this.actionTime < 4) {
          this.deathBurst = 0.16;
          const p = this.body.getWorldPosition(new THREE.Vector3());
          p.add(new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.3) * 14, (Math.random() - 0.5) * 30));
          spawnExplosion(g, p, 1.5 + Math.random() * 2);
          if (Math.random() < 0.4) g.sfx.play('explosion', 0.6);
        }
        if (this.actionTime > 2.4 && this.actionTime - dt <= 2.4) {
          spawnExplosion(g, this.coreNode.getWorldPosition(new THREE.Vector3()), 9);
          g.fx.flash(1, 1.2);
          g.fx.shake(1);
          g.sfx.play('megabeam');
          this.coreNode.visible = false;
        }
        break;
      }
      default:
        break;
    }

    // ---- stomp shockwave ring ----
    if (this.ringRadius >= 0) {
      this.ringRadius += S.stomp.speed * dt;
      const pd = Math.hypot(px - this.ringCenter.x, pz - this.ringCenter.z);
      if (!this.ringHit && Math.abs(pd - this.ringRadius) < 3.5 && clearance(g) < S.stomp.safeHeight && g.player.iframes <= 0) {
        this.ringHit = true;
        damagePlayer(g, S.stomp.damage);
        g.bodies.get(player)?.applyImpulse({ x: 0, y: 26, z: 0 }, true);
      }
      this.ring.visible = true;
      this.ring.position.set(this.ringCenter.x, this.ringCenter.y + 0.8, this.ringCenter.z);
      this.ring.scale.set(this.ringRadius, 14, this.ringRadius);
      (this.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.ringRadius / S.stomp.range);
      if (this.ringRadius > S.stomp.range) {
        this.ringRadius = -1;
        this.ring.visible = false;
      }
    }

    // ---- walk: turn to face the player, hold a preferred distance ----
    const speed = (S.walkSpeed + (S.walkSpeedMax - S.walkSpeed) * rage) * (canWalk ? 1 : 0);
    if (canWalk) {
      let d = bearing - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const turn = S.turnRate * (1 + rage) * (this.barrierUp ? S.barrierTurnMult : 1) * dt;
      this.yaw += Math.max(-turn, Math.min(turn, d));
      const want = dist > S.preferDist + 8 ? 1 : dist < S.preferDist - 14 ? -0.6 : 0;
      this.vel.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(speed * want);
    } else {
      this.vel.set(0, 0, 0);
    }
    this.pos.addScaledVector(this.vel, dt);
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 62) {
      // stay on the open ground around the apron
      this.pos.x *= 62 / r;
      this.pos.z *= 62 / r;
    }
    this.pos.y = g.arena!.groundHeight(this.pos.x, this.pos.z);

    // ---- turrets ----
    if (!this.dead && this.action !== 'knockdown' && this.action !== 'stagger') {
      this.volleyTimer -= dt;
      const interval = S.turret.interval - (S.turret.interval - S.turret.intervalMin) * rage + (this.phase === 2 ? 1 : 0);
      if (this.volleyTimer <= 0 && this.action !== 'chargeWarn') {
        this.volleyTimer = interval;
        // alternate halves of the rim, so a volley is a stream to move through
        // rather than one wall of bolts
        this.volleyHalf = 1 - this.volleyHalf;
        this.turrets.forEach((t, i) => {
          if (!t.alive || i % 2 !== this.volleyHalf) return;
          t.burst = S.turret.burst;
          t.timer = Math.random() * 0.5;
        });
      }
      for (const t of this.turrets) {
        if (!t.alive) continue;
        const wp = t.node.getWorldPosition(this.tmp);
        const aim = Math.atan2(px - wp.x, pz - wp.z) - this.yaw;
        let dy = aim - t.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        t.yaw += Math.max(-2.2 * dt, Math.min(2.2 * dt, dy));
        t.node.rotation.y = t.yaw;
        if (t.burst <= 0) continue;
        t.timer -= dt;
        if (t.timer > 0) continue;
        t.timer = 0.16;
        t.burst -= 1;
        // only turrets on the player's side of the hull have a shot
        const radial = this.tmp.set(wp.x - this.pos.x, 0, wp.z - this.pos.z).normalize();
        const side = radial.x * (px - wp.x) + radial.z * (pz - wp.z);
        if (side < -4) continue;
        const origin = new THREE.Vector3(wp.x, wp.y + 1.5, wp.z);
        const lead = dist / S.turret.speed;
        const target = new THREE.Vector3(
          px + Velocity.x[player] * lead * 0.65 + (Math.random() - 0.5) * 3,
          Transform.y[player] + 0.6,
          pz + Velocity.z[player] * lead * 0.65 + (Math.random() - 0.5) * 3,
        );
        const dir = target.sub(origin).normalize();
        origin.addScaledVector(dir, 6);
        spawnProjectile(g, origin, dir, {
          speed: S.turret.speed, damage: S.turret.damage, range: 340, splash: 0, fromPlayer: false, kind: 'beam', color: 0xff5028, scale: 2.2,
        });
        g.sfx.play('rifle', 0.2);
      }
    }

    this.pose(dt);

    // ---- HUD ----
    let status = tr('PHASE 1 — SIEGE');
    if (this.dead) status = '';
    else if (this.action === 'knockdown') status = tr('KNOCKED DOWN — CORE EXPOSED');
    else if (this.action === 'sweepWarn' || this.action === 'sweep') status = tr('MEGA-BEAM SWEEP');
    else if (this.action === 'chargeWarn') status = tr('CHARGING — TAKE COVER OR DEFLECT');
    else if (this.barrierUp) status = tr('PHASE 2 — BARRIER UP: BEAMS INEFFECTIVE');
    else if (this.phase === 2) status = tr('PHASE 2 — BARRIER DOWN');
    else if (this.phase === 3) status = tr('PHASE 3 — CORE EXPOSED');
    else if (this.exposed) status = tr('CORE EXPOSED');
    g.hud.setBoss({ name: this.name, hp: this.hp / this.hpMax, status, marks: [S.phase2, S.phase3] });
  }

  // ---------- attacks ----------

  private placeStrip(mesh: THREE.Mesh, angle: number, opacity: number): void {
    mesh.visible = true;
    mesh.position.set(this.pos.x, this.pos.y + 0.6, this.pos.z);
    mesh.rotation.y = angle;
    (mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }

  private emitter(out: THREE.Vector3): THREE.Vector3 {
    return this.body.localToWorld(out.set(0, -5.1, 17.5));
  }

  private updateSweep(dt: number): void {
    const g = this.g;
    const S = this.S.sweep;
    const dx = Math.sin(this.sweepAngle);
    const dz = Math.cos(this.sweepAngle);
    const NEAR = 24;
    // the blade runs along the ground from NEAR out to the first ruin it meets
    const g0 = new THREE.Vector3(this.pos.x + dx * NEAR, 0, this.pos.z + dz * NEAR);
    g0.y = g.arena!.groundHeight(g0.x, g0.z) + 2.4;
    const far = new THREE.Vector3(this.pos.x + dx * S.length, 0, this.pos.z + dz * S.length);
    far.y = g.arena!.groundHeight(far.x, far.z) + 2.4;
    const along = far.clone().sub(g0);
    const full = along.length();
    along.divideScalar(full);
    const toi = staticHit(g, g0.x, g0.y + 1.5, g0.z, along.x, along.y, along.z, full);
    const len = toi >= 0 ? toi : full;
    const blocker = toi >= 0 ? lastStaticHandle() : -1;
    const end = g0.clone().addScaledVector(along, len);

    // visual: emitter -> ground, then along the ground
    const e = this.emitter(new THREE.Vector3());
    const [c0, w0, c1, w1] = this.beam.children as THREE.Mesh[];
    const lay = (mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, radius: number) => {
      mesh.position.copy(from);
      mesh.lookAt(to);
      mesh.scale.set(radius, radius, from.distanceTo(to));
    };
    const flick = 0.85 + Math.random() * 0.3;
    lay(c0, e, g0, 0.9 * flick);
    lay(w0, e, g0, 2.2 * flick);
    lay(c1, g0, end, 1.1 * flick);
    lay(w1, g0, end, S.width * 0.5 * flick);
    this.beam.visible = true;
    this.warnA.visible = false;
    this.warnB.visible = false;

    // scorch the ground along the blade
    this.scorchTimer -= dt;
    if (this.scorchTimer <= 0) {
      this.scorchTimer = 0.05;
      const d = NEAR + Math.random() * len;
      const p = new THREE.Vector3(this.pos.x + dx * d, 0, this.pos.z + dz * d);
      p.y = g.arena!.groundHeight(p.x, p.z);
      g.fx.impact(p, 'megabeam', 1.3, 0);
      // the ruin that stops the blade takes the punishment: it survives one pass, not two
      if (blocker >= 0) {
        g.fx.impact(end, 'megabeam', 1.6, 0);
        g.arena?.damageRuinCollider(blocker, 55, g0);
      }
    }

    // player: caught if inside the blade, on the ground side of a jump, not dashing through
    if (this.sweepHit) return;
    const p = g.player.eid;
    const rx = Transform.x[p] - this.pos.x;
    const rz = Transform.z[p] - this.pos.z;
    const a = rx * dx + rz * dz;
    const lateral = Math.abs(rx * dz - rz * dx);
    if (a < NEAR || a > NEAR + len || lateral > S.width * 0.5 + 0.8) return;
    if (clearance(g) > S.jumpHeight || g.player.iframes > 0) return;
    this.sweepHit = true;
    damagePlayer(g, S.damage);
  }

  private fireCharged(): void {
    const g = this.g;
    const S = this.S.charged;
    const p = g.player.eid;
    const from = this.coreNode.getWorldPosition(new THREE.Vector3());
    const to = new THREE.Vector3(Transform.x[p], Transform.y[p] + 0.6, Transform.z[p]);
    const dir = to.clone().sub(from);
    const dist = dir.length();
    dir.divideScalar(dist);
    const toi = staticHit(g, from.x, from.y, from.z, dir.x, dir.y, dir.z, dist);
    const covered = toi >= 0 && toi < dist - 2;
    const blocker = covered ? lastStaticHandle() : -1;
    const end = covered ? from.clone().addScaledVector(dir, toi) : to;
    spawnBeamFlash(g, from, end, 4.5, 0xff5a2a, 0.9);
    spawnExplosion(g, end, covered ? 4 : 2.5);
    g.fx.flash(1, 1.0);
    g.fx.shake(0.9);
    g.scene.postfx.kick(1.6);
    g.sfx.stop('bossCharge');
    g.sfx.play('megabeam');
    g.fx.impact(end, 'megabeam', 4, 0);
    if (covered) {
      // whatever you hid behind does not survive it
      g.arena?.damageRuinCollider(blocker, 99999, from);
      g.hud.showTaunt(tr('The ruins took it!'), 2000);
    } else if (g.player.shieldPerfect > 0) {
      // perfect deflect: the shot goes straight back into the core
      spawnBeamFlash(g, to, from, 3, 0x7fd8ff, 0.7);
      spawnHitSpark(g, from);
      this.hp -= S.deflectDamage * g.difficulty.playerDamage;
      g.player.damageDealt += S.deflectDamage * g.difficulty.playerDamage;
      g.fx.damageNumber(from, S.deflectDamage * g.difficulty.playerDamage, true);
      g.fx.hitStop(4);
      g.hud.showBanner(tr('PERFECT DEFLECT'), 1600);
      if (this.hp <= 0) this.die();
    } else {
      damagePlayer(g, S.damage, true, true);
    }
  }

  // ---------- pose: gait, IK, body ----------

  private homeFoot(angle: number, out: THREE.Vector3): THREE.Vector3 {
    const a = angle + this.yaw;
    out.set(this.pos.x + Math.cos(a) * FOOT_R, 0, this.pos.z - Math.sin(a) * FOOT_R);
    out.y = this.g.arena!.groundHeight(out.x, out.z);
    return out;
  }

  private orient(obj: THREE.Object3D, dir: THREE.Vector3, outward: THREE.Vector3): void {
    const y = dir.clone().negate();
    const z = outward.clone().addScaledVector(y, -outward.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    obj.quaternion.setFromRotationMatrix(this.m4.makeBasis(x, y, z));
  }

  private footfall(leg: Leg): void {
    const g = this.g;
    const p = g.player.eid;
    const d = Math.hypot(Transform.x[p] - leg.planted.x, Transform.z[p] - leg.planted.z);
    g.sfx.play('bossStep', Math.min(1, 60 / Math.max(30, d)));
    g.fx.shake(Math.min(0.35, 14 / Math.max(14, d)));
    g.arena?.blast(leg.planted, 1.6);
    g.fx.impact(leg.planted, 'stomp', 1.5);
    // stepped on: hurts, and the suit is thrown clear instead of squashed into the ground
    if (d < 6.5 && clearance(g) < 6 && !this.dead) {
      damagePlayer(g, this.S.stomp.damage * 0.7, true, true);
      const body = g.bodies.get(p);
      const ox = d > 0.1 ? (Transform.x[p] - leg.planted.x) / d : 1;
      const oz = d > 0.1 ? (Transform.z[p] - leg.planted.z) / d : 0;
      const x = leg.planted.x + ox * 8;
      const z = leg.planted.z + oz * 8;
      body?.setTranslation({ x, y: g.arena!.groundHeight(x, z) + 2.2, z }, true);
      body?.setLinvel({ x: ox * 14, y: 9, z: oz * 14 }, true);
    }
  }

  private pose(dt: number): void {
    const g = this.g;
    const dyingSink = this.action === 'dying' ? Math.min(1, this.actionTime / 3) : 0;
    this.height += (this.heightTarget - this.height) * (1 - Math.exp(-(this.action === 'knockdown' ? 5 : 2.5) * dt));
    this.shellOpen += ((this.phase === 3 || this.action === 'knockdown' || this.action === 'stagger' ? 1 : this.exposeTimer > 0 ? 0.75 : 0) - this.shellOpen) * (1 - Math.exp(-3 * dt));

    // ---- gait: diagonal pairs, a foot steps when it trails its home spot ----
    const stepTime = 0.75;
    const home = new THREE.Vector3();
    const pairBusy = [false, false];
    for (let i = 0; i < 4; i++) if (this.legs[i].t >= 0) pairBusy[i % 2] = true;
    for (let i = 0; i < 4; i++) {
      const leg = this.legs[i];
      this.homeFoot(leg.angle, home);
      if (leg.t < 0) {
        const err = Math.hypot(home.x - leg.planted.x, home.z - leg.planted.z);
        if (err > 8 && !pairBusy[(i + 1) % 2] && this.action !== 'dying') {
          leg.t = 0;
          leg.from.copy(leg.planted);
          leg.to.copy(home).addScaledVector(this.vel, stepTime * 1.1);
          leg.to.y = g.arena!.groundHeight(leg.to.x, leg.to.z);
          pairBusy[i % 2] = true;
        }
      } else {
        leg.t += dt / stepTime;
        const t = Math.min(1, leg.t);
        const e = t * t * (3 - 2 * t);
        leg.planted.lerpVectors(leg.from, leg.to, e);
        leg.planted.y += Math.sin(t * Math.PI) * 9;
        if (t >= 1) {
          leg.t = -1;
          leg.planted.copy(leg.to);
          this.footfall(leg);
        }
      }
    }

    // ---- body ----
    const feetY = this.legs.reduce((s, l) => s + l.planted.y, 0) / 4;
    const bob = Math.sin(g.elapsed * 1.3) * 0.5;
    this.body.position.set(this.pos.x, feetY + this.height + bob - dyingSink * 6, this.pos.z);
    this.body.rotation.set(this.pitch, this.yaw, Math.sin(g.elapsed * 0.9) * 0.012 + dyingSink * 0.25, 'YXZ');
    this.shells[0].rotation.z = -this.shellOpen * 1.15;
    this.shells[1].rotation.z = this.shellOpen * 1.15;
    this.root.updateMatrixWorld(true);

    // core brightness: dim under the shell, hot when exposed, blinding while charging
    let glow = 3 + this.shellOpen * 6 + Math.sin(g.elapsed * 5) * 1.2;
    if (this.action === 'chargeWarn') glow += 40 * Math.pow(this.actionTime / (this.S.charged.telegraph * g.difficulty.telegraph), 2);
    if (this.action === 'sweepWarn') glow += 8;
    for (const m of this.coreMats) m.emissiveIntensity = glow;

    // ---- legs: two-bone IK from hip to foot, knees up and out ----
    const hip = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const outward = new THREE.Vector3();
    const side = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (const leg of this.legs) {
      this.body.localToWorld(hip.set(Math.cos(leg.angle) * HIP_R, -2, -Math.sin(leg.angle) * HIP_R));
      outward.set(Math.cos(leg.angle + this.yaw), 0, -Math.sin(leg.angle + this.yaw));
      dir.copy(leg.planted).sub(hip);
      const d = THREE.MathUtils.clamp(dir.length(), L2 - L1 + 1, L1 + L2 - 1);
      dir.normalize();
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      // bend direction: world up, made perpendicular to the hip->foot line
      side.copy(UP).addScaledVector(dir, -UP.dot(dir)).normalize();
      leg.kneePos.copy(hip).addScaledVector(dir, a).addScaledVector(side, h);
      const foot = hip.clone().addScaledVector(dir, d);

      leg.upper.position.copy(hip);
      this.orient(leg.upper, this.tmp.copy(leg.kneePos).sub(hip).normalize(), outward);
      leg.lower.position.copy(leg.kneePos);
      const shin = foot.clone().sub(leg.kneePos).normalize();
      this.orient(leg.lower, shin, outward);
      leg.foot.position.copy(foot);
      leg.foot.rotation.set(0, this.yaw, 0);

      leg.footBody.setNextKinematicTranslation({ x: foot.x, y: foot.y + 2.2, z: foot.z });
      const mid = leg.kneePos.clone().add(foot).multiplyScalar(0.5);
      q.setFromUnitVectors(UP, shin.negate());
      leg.shinBody.setNextKinematicTranslation({ x: mid.x, y: mid.y, z: mid.z });
      leg.shinBody.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
    this.root.updateMatrixWorld(true);

    // ---- keep the hittable entities on their parts ----
    const p = new THREE.Vector3();
    for (const part of this.parts.values()) {
      this.partPos(part, p);
      Transform.x[part.eid] = p.x;
      Transform.y[part.eid] = p.y;
      Transform.z[part.eid] = p.z;
    }
  }
}

export function createTyphon(g: Game): BossLike {
  return new Typhon(g);
}
