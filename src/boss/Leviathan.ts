// LEVIATHAN, the Sand Wyrm: a segmented burrowing machine. Most of the fight it
// is under your feet.
//   1 Hunt     tunnels toward you, breaches under a marked circle, arcs over, dives
//   2 Barrage  surfaces to lob mortars; its tail slams out shockwaves
//   3 Frenzy   faster, more breaches per cycle, every dive sends a shockwave
// Weak points: the maw (break it and the wyrm crashes, stunned) and the tail
// reactor, which only shows while it is surfaced or stunned.
import * as THREE from 'three/webgpu';
import { t as tr } from '../i18n';
import { DamageType, Transform, Velocity, type DamageTypeId } from '../components';
import { spawnExplosion } from '../systems/render';
import type { BossLike, Game } from '../game/types';
import { BossBase, GroundMark, Shockwave, glow, steel, type Hints, type Part } from './BossBase';

export const LEVIATHAN = {
  hp: 44000,
  marks: [0.6, 0.3] as [number, number],
  speed: 28,
  depth: 9,
  breach: { telegraph: 1.0, radius: 9, damage: 110, up: 38, forward: 15, gravity: 32, landRadius: 7.5, landDamage: 90, perCycle: 3 },
  surface: { time: 10, height: 13, mortarInterval: 2.4, mortars: 4, mortarTime: 1.6, mortarRadius: 6, mortarDamage: 70, slamInterval: 4.5, slamDamage: 55 },
  maw: { hp: 950, stunTime: 5 },
  mult: { hull: 0.6, maw: 1.2, reactor: 2, explosiveVsMaw: 1.6 },
};

const N = 16;
const SPACING = 5.2;
const STEP = 0.8;

interface Mortar {
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  mesh: THREE.Mesh;
  mark: GroundMark;
}

export class Leviathan extends BossBase {
  readonly name = 'LEVIATHAN';
  protected marks = LEVIATHAN.marks;

  private head = new THREE.Group();
  private jaws: THREE.Mesh[] = [];
  private mawMat: THREE.MeshStandardMaterial;
  private reactorMat: THREE.MeshStandardMaterial;
  private segs: THREE.Object3D[] = [];
  private trail: THREE.Vector3[] = [];
  private headPos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private heading = 0;
  private breaches = 0;
  private target = new THREE.Vector3();
  private landAt = new THREE.Vector3();
  private landIn = 0;
  private crossed = false;
  private mark: GroundMark;
  private landMark: GroundMark;
  private mound: THREE.Mesh;
  private shock: Shockwave;
  private mortars: Mortar[] = [];
  private pool: GroundMark[] = [];
  private mortarTimer = 2;
  private slamTimer = 3;
  private tailAt = new THREE.Vector3();
  private tailUp = 0;
  private jawOpen = 0;
  private rumble = 0;
  private tmp = new THREE.Vector3();

  constructor(g: Game) {
    super(g, LEVIATHAN.hp);
    const hide = steel(0x8f775a, 0.7, 0.3);
    const dark = glow(new THREE.Color(1.4, 0.4, 0.1), 1.6); // hot seams between the plates
    const bone = steel(0xc9b58f, 0.6, 0.2);
    this.mawMat = glow(new THREE.Color(1.6, 0.45, 0.1), 4);
    this.reactorMat = glow(new THREE.Color(0.3, 1.5, 0.9), 5);

    // head: blunt drill snout, four mandibles round a glowing maw
    this.head.add(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 7, 8).rotateX(Math.PI / 2), hide));
    this.head.add(new THREE.Mesh(new THREE.CircleGeometry(2.3, 12).translate(0, 0, 3.55), this.mawMat));
    const jawGeo = new THREE.ConeGeometry(1.0, 5.5, 4).rotateX(Math.PI / 2).translate(0, 0, 2.75);
    for (let i = 0; i < 4; i++) {
      const jaw = new THREE.Mesh(jawGeo, bone);
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      jaw.position.set(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 3);
      jaw.userData.a = a;
      this.jaws.push(jaw);
      this.head.add(jaw);
    }
    this.root.add(this.head);

    for (let i = 1; i < N; i++) {
      const k = i / (N - 1);
      const r = 3.3 - k * 1.5;
      const seg = new THREE.Group();
      seg.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r, 4.4, 8).rotateX(Math.PI / 2), hide));
      seg.add(new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, 0.3, 4, 8), dark));
      seg.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, r * 0.9, 2.6).translate(0, r + 0.2, 0), bone));
      if (i === N - 1) {
        // tail reactor
        seg.add(new THREE.Mesh(new THREE.IcosahedronGeometry(2.5, 1).translate(0, 0, -3.2), this.reactorMat));
        for (let j = 0; j < 3; j++) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 5).translate(0, 2.4, -3), dark);
          fin.rotation.z = (j * Math.PI * 2) / 3;
          seg.add(fin);
        }
      }
      this.segs.push(seg);
      this.root.add(seg);
    }
    this.root.traverse((o) => {
      o.castShadow = true;
    });

    const scene = g.scene.scene;
    this.mark = new GroundMark(scene);
    this.landMark = new GroundMark(scene);
    for (let i = 0; i < 6; i++) this.pool.push(new GroundMark(scene, new THREE.Color(3.2, 1.2, 0.2)));
    this.shock = new Shockwave(g);
    this.mound = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 8).scale(6, 1.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x9a7f5e, roughness: 1, flatShading: true }),
    );
    scene.add(this.mound);

    // starts buried, far side of the apron, heading for the player
    this.headPos.set(0, 0, -80);
    this.headPos.y = this.ground(0, -80) - LEVIATHAN.depth;
    for (let i = 0; i < (N * SPACING) / STEP + 8; i++) this.trail.push(new THREE.Vector3(0, this.headPos.y, -80 - i * STEP));
    this.setAction('burrow');

    this.addPart('maw', 0, 4.6, LEVIATHAN.maw.hp, (out) => this.head.localToWorld(out.set(0, 0, 3)));
    for (const [n, i] of [[0, 3], [1, 7], [2, 11]] as const) this.addPart('hull', n, 3.6, 0, (out) => this.segs[i].getWorldPosition(out));
    this.addPart('reactor', 0, 3.8, 0, (out) => this.segs[N - 2].localToWorld(out.set(0, 0, -3.2)));
    this.poseBody(0);
  }

  // ---------- BossBase ----------

  get exposed(): boolean {
    return this.action === 'surface' || this.action === 'stunned';
  }

  protected hidden(part: Part): boolean {
    const p = part.at(this.tmp);
    return p.y < this.ground(p.x, p.z) - 1;
  }

  protected order(): string[] {
    return this.exposed ? ['reactor', 'maw', 'hull'] : ['maw', 'hull', 'reactor'];
  }

  protected multiplier(part: Part, kind: DamageTypeId): number {
    const M = LEVIATHAN.mult;
    if (part.kind === 'reactor') return M.reactor;
    if (part.kind === 'maw') return kind === DamageType.Explosive ? M.explosiveVsMaw : M.maw;
    return M.hull;
  }

  protected partLabel(part: Part): string {
    if (part.kind === 'maw') return tr('MAW');
    if (part.kind === 'reactor') return tr('TAIL REACTOR');
    return tr('ARMOR SEGMENT');
  }

  protected status(): string {
    if (this.action === 'stunned') return tr('STUNNED — TAIL REACTOR EXPOSED');
    if (this.action === 'surface') return tr('SURFACED — TAIL REACTOR EXPOSED');
    if (this.action === 'breachWarn') return tr('BREACHING — MOVE');
    return [tr('PHASE 1 — HUNT'), tr('PHASE 2 — BARRAGE'), tr('PHASE 3 — FRENZY')][this.phase - 1];
  }

  protected center(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.headPos);
    out.y = Math.max(out.y, this.ground(out.x, out.z) + 2);
    return out;
  }

  protected onBreak(part: Part): void {
    if (part.kind !== 'maw') return;
    for (const j of this.jaws) j.visible = false;
    this.vel.set(0, Math.min(0, this.vel.y), 0);
    this.mark.hide();
    this.landMark.hide();
    this.setAction('stunned');
    this.placeTail();
    this.g.hud.showTaunt(tr('Its jaw is gone — the reactor is open!'), 3000);
    this.g.sfx.play('groan');
    this.g.fx.shake(0.5);
  }

  protected onPhase(n: number): void {
    const g = this.g;
    if (n === 2) {
      g.hud.showWarning(tr('SEISMIC SURGE'), 3000);
      g.hud.showTaunt(tr('It is surfacing — incoming mortars!'), 4000);
      this.breaches = 99; // surface at the next chance
    } else {
      g.hud.showWarning(tr('LEVIATHAN FRENZY'), 3000);
      g.hud.showTaunt(tr('It will not stop — stay off the ground when it lands!'), 4000);
    }
    g.sfx.play('alarm');
  }

  protected onDeath(): void {
    this.mark.hide();
    this.landMark.hide();
    this.vel.set(0, 0, 0);
  }

  protected hints(): Hints {
    const g = this.g;
    const e = g.player.eid;
    const px = Transform.x[e];
    const pz = Transform.z[e];
    const B = LEVIATHAN.breach;
    let dash = false;
    if (this.action === 'breachWarn' && B.telegraph * g.difficulty.telegraph - this.actionTime < 0.5 && Math.hypot(this.target.x - px, this.target.z - pz) < B.radius + 2) dash = true;
    if (this.action === 'breach' && this.landIn < 0.5 && Math.hypot(this.landAt.x - px, this.landAt.z - pz) < B.landRadius + 2) dash = true;
    for (const m of this.mortars) if (m.dur - m.t < 0.45 && Math.hypot(m.to.x - px, m.to.z - pz) < LEVIATHAN.surface.mortarRadius + 1) dash = true;
    const jump = this.shock.active && this.shock.gap() > -2 && this.shock.gap() < 9;
    const visible = (kind: string) => [...this.parts.values()].find((p) => p.kind === kind && !this.hidden(p))?.eid;
    const aim = (this.exposed ? visible('reactor') : undefined) ?? visible('maw') ?? visible('hull') ?? -1;
    return { jump, dash, aim, prefer: this.exposed ? 38 : 46 };
  }

  protected extra(): Record<string, unknown> {
    return { headY: this.headPos.y - this.ground(this.headPos.x, this.headPos.z), breaches: this.breaches, mortars: this.mortars.length, shock: this.shock.radius, tailUp: this.tailUp };
  }

  // ---------- behaviour ----------

  protected tick(dt: number): void {
    const g = this.g;
    const S = LEVIATHAN;
    const tele = g.difficulty.telegraph;
    const P = this.player(new THREE.Vector3());
    const e = g.player.eid;
    const rage = this.phase === 3 ? 1.3 : 1;
    this.shock.update(dt);
    this.updateMortars(dt);
    const gy = this.ground(this.headPos.x, this.headPos.z);
    let showMound = false;

    switch (this.action) {
      case 'burrow': {
        // steer under the sand toward the player
        showMound = true;
        const want = Math.atan2(P.x - this.headPos.x, P.z - this.headPos.z);
        let d = want - this.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.heading += Math.max(-2.4 * dt, Math.min(2.4 * dt, d));
        const sp = S.speed * rage;
        this.headPos.x += Math.sin(this.heading) * sp * dt;
        this.headPos.z += Math.cos(this.heading) * sp * dt;
        this.headPos.y += (gy - S.depth - this.headPos.y) * Math.min(1, dt * 4);
        this.rumble -= dt;
        if (this.rumble <= 0) {
          this.rumble = 0.25;
          g.arena?.blast(new THREE.Vector3(this.headPos.x, gy, this.headPos.z), 0.7);
        }
        const dist = Math.hypot(P.x - this.headPos.x, P.z - this.headPos.z);
        const surfaceDue = this.phase >= 2 && this.breaches >= S.breach.perCycle + (this.phase === 3 ? 1 : 0);
        if (surfaceDue && dist < 60 && this.actionTime > 1) {
          this.breaches = 0;
          this.setAction('rise');
          g.sfx.play('groan', 0.6);
        } else if ((dist < 16 || this.actionTime > 4.5) && this.actionTime > 0.8) {
          this.target.set(P.x + Velocity.x[e] * 0.35, 0, P.z + Velocity.z[e] * 0.35);
          this.target.y = this.ground(this.target.x, this.target.z);
          this.setAction('breachWarn');
          g.sfx.play('bossStep', 0.9);
        }
        break;
      }
      case 'breachWarn': {
        showMound = true;
        const w = S.breach.telegraph * tele / (this.phase === 3 ? 1.2 : 1);
        this.mark.show(this.target.x, this.target.y, this.target.z, S.breach.radius, this.actionTime / w);
        this.headPos.x += (this.target.x - this.headPos.x) * Math.min(1, dt * 5);
        this.headPos.z += (this.target.z - this.headPos.z) * Math.min(1, dt * 5);
        g.fx.shake(0.04);
        if (this.actionTime >= w) this.launch();
        break;
      }
      case 'breach': {
        this.vel.y -= S.breach.gravity * dt;
        this.headPos.addScaledVector(this.vel, dt);
        this.landIn -= dt;
        this.landMark.show(this.landAt.x, this.landAt.y, this.landAt.z, S.breach.landRadius, Math.max(0, 1 - this.landIn / 2.4));
        const below = this.headPos.y < this.ground(this.headPos.x, this.headPos.z);
        if (this.vel.y < 0 && below && !this.crossed) {
          this.crossed = true;
          this.landMark.hide();
          const at = new THREE.Vector3(this.headPos.x, this.ground(this.headPos.x, this.headPos.z), this.headPos.z);
          this.crater(at, 3);
          if (this.landIn < 50) this.strike(at.x, at.z, S.breach.landRadius, S.breach.landDamage, 7);
          if (this.phase === 3 && this.landIn < 50) this.shock.start(at, 34, 70, S.surface.slamDamage);
        }
        if (this.crossed && this.headPos.y < this.ground(this.headPos.x, this.headPos.z) - S.depth) {
          this.breaches += 1;
          this.setAction('burrow');
        }
        break;
      }
      case 'rise': {
        // come up facing the player and hold there
        const want = Math.atan2(P.x - this.headPos.x, P.z - this.headPos.z);
        this.heading = want;
        this.headPos.y += 9 * dt;
        this.headPos.x += Math.sin(this.heading) * 3 * dt;
        this.headPos.z += Math.cos(this.heading) * 3 * dt;
        if (this.headPos.y > gy - 1 && this.headPos.y - 9 * dt <= gy - 1) this.crater(new THREE.Vector3(this.headPos.x, gy, this.headPos.z), 2.4);
        if (this.headPos.y >= gy + S.surface.height) {
          this.setAction('surface');
          this.placeTail();
          this.mortarTimer = 1;
          this.slamTimer = 2.5;
        }
        break;
      }
      case 'surface': {
        const sway = Math.sin(g.elapsed * 0.9);
        this.heading = Math.atan2(P.x - this.headPos.x, P.z - this.headPos.z);
        this.headPos.y = gy + S.surface.height + sway * 1.5;
        this.mortarTimer -= dt;
        if (this.mortarTimer <= 0) {
          this.mortarTimer = S.surface.mortarInterval / rage;
          this.lob(P, S.surface.mortars + this.phase - 2);
        }
        this.slamTimer -= dt;
        if (this.slamTimer <= 0) {
          this.slamTimer = S.surface.slamInterval / rage;
          const at = this.tailAt.clone();
          at.y = this.ground(at.x, at.z);
          this.crater(at, 1.6);
          this.shock.start(at, 32, 75, S.surface.slamDamage);
        }
        if (this.actionTime >= S.surface.time) {
          // back under: nose down
          this.vel.set(Math.sin(this.heading) * 10, 6, Math.cos(this.heading) * 10);
          this.crossed = false;
          this.landIn = 99;
          this.landAt.set(0, -999, 0);
          this.setAction('breach');
          this.breaches = -1;
        }
        break;
      }
      case 'stunned': {
        // lying on the surface
        this.vel.y -= 40 * dt;
        this.headPos.y = Math.max(gy + 2.6, this.headPos.y + this.vel.y * dt);
        if (this.headPos.y <= gy + 2.6) this.vel.y = 0;
        if (this.actionTime >= S.maw.stunTime) {
          this.addPart('maw', 0, 4.6, S.maw.hp, (out) => this.head.localToWorld(out.set(0, 0, 3)));
          for (const j of this.jaws) j.visible = true;
          this.vel.set(Math.sin(this.heading) * 8, 14, Math.cos(this.heading) * 8);
          this.crossed = false;
          this.landIn = 99;
          this.landAt.set(0, -999, 0);
          this.setAction('breach');
          g.sfx.play('groan', 0.6);
        }
        break;
      }
      default: {
        // dying: sink where it is
        this.headPos.y = Math.max(gy + 2, this.headPos.y - 12 * dt);
        break;
      }
    }

    if (this.action !== 'breachWarn') this.mark.hide();
    if (this.action !== 'breach') this.landMark.hide();
    this.mound.visible = showMound && !this.dead;
    this.mound.position.set(this.headPos.x, gy - 0.3, this.headPos.z);
    this.pos.copy(this.headPos);
    this.yaw = this.heading;
    this.poseBody(dt);
  }

  private launch(): void {
    const g = this.g;
    const B = LEVIATHAN.breach;
    this.mark.hide();
    this.headPos.set(this.target.x, this.target.y - 5, this.target.z);
    this.heading = Math.atan2(Transform.x[g.player.eid] - this.headPos.x, Transform.z[g.player.eid] - this.headPos.z) + (Math.random() - 0.5) * 1.2;
    this.vel.set(Math.sin(this.heading) * B.forward, B.up, Math.cos(this.heading) * B.forward);
    this.crater(this.target, 3.2);
    if (this.strike(this.target.x, this.target.z, B.radius, B.damage, 8)) {
      g.bodies.get(g.player.eid)?.applyImpulse({ x: 0, y: 34, z: 0 }, true);
    }
    // where it comes back down
    const air = (2 * B.up) / B.gravity + 0.25;
    this.landIn = air;
    this.landAt.set(this.target.x + this.vel.x * air, 0, this.target.z + this.vel.z * air);
    this.landAt.y = this.ground(this.landAt.x, this.landAt.z);
    this.crossed = false;
    this.setAction('breach');
    g.sfx.play('megabeam', 0.5);
  }

  private crater(at: THREE.Vector3, size: number): void {
    const g = this.g;
    spawnExplosion(g, at.clone().setY(at.y + 1), size);
    g.fx.impact(at, 'stomp', size);
    g.fx.impact(at, 'blast', size * 0.6);
    g.arena?.blast(at, size);
    g.fx.shake(Math.min(0.7, size * 0.2));
    g.sfx.play('stomp', 0.9);
  }

  /** The tail comes up beside the head while it is surfaced or stunned. */
  private placeTail(): void {
    const side = this.heading + Math.PI / 2 + (Math.random() < 0.5 ? 0 : Math.PI);
    this.tailAt.set(this.headPos.x + Math.sin(side) * 22, 0, this.headPos.z + Math.cos(side) * 22);
    this.tailAt.y = this.ground(this.tailAt.x, this.tailAt.z);
  }

  private lob(P: THREE.Vector3, count: number): void {
    const g = this.g;
    const e = g.player.eid;
    const S = LEVIATHAN.surface;
    const from = this.head.localToWorld(new THREE.Vector3(0, 0, 4));
    for (let i = 0; i < count && this.pool.length > 0; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = i === 0 ? 0 : 7 + Math.random() * 12;
      const lead = i === 1 ? S.mortarTime * 0.7 : 0;
      const to = new THREE.Vector3(P.x + Velocity.x[e] * lead + Math.cos(a) * r, 0, P.z + Velocity.z[e] * lead + Math.sin(a) * r);
      to.y = this.ground(to.x, to.z);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), this.mawMat);
      g.scene.scene.add(mesh);
      this.mortars.push({ from: from.clone(), to, t: -i * 0.15, dur: S.mortarTime * g.difficulty.telegraph, mesh, mark: this.pool.pop()! });
    }
    this.jawOpen = 1;
    g.sfx.play('bazooka', 0.7);
  }

  private updateMortars(dt: number): void {
    const g = this.g;
    const S = LEVIATHAN.surface;
    for (let i = this.mortars.length - 1; i >= 0; i--) {
      const m = this.mortars[i];
      m.t += dt;
      const k = Math.max(0, m.t / m.dur);
      if (k < 1) {
        m.mesh.position.lerpVectors(m.from, m.to, k);
        m.mesh.position.y += Math.sin(k * Math.PI) * 34;
        m.mark.show(m.to.x, m.to.y, m.to.z, S.mortarRadius, k);
        continue;
      }
      g.scene.scene.remove(m.mesh);
      m.mark.hide();
      this.pool.push(m.mark);
      this.mortars.splice(i, 1);
      spawnExplosion(g, m.to.clone().setY(m.to.y + 1), 2.4);
      g.fx.impact(m.to, 'blast', 1.3);
      g.sfx.play('explosion', 0.6);
      if (!this.dead) this.strike(m.to.x, m.to.z, S.mortarRadius, S.mortarDamage, 8);
    }
  }

  private poseBody(dt: number): void {
    const g = this.g;
    // breadcrumb trail behind the head
    while (this.trail[0].distanceTo(this.headPos) >= STEP) {
      const next = this.trail[0].clone().add(this.tmp.copy(this.headPos).sub(this.trail[0]).setLength(STEP));
      this.trail.unshift(next);
      this.trail.pop();
    }
    // knocked out (or dead) the whole body drops onto the sand instead of hanging on its path
    if (this.action === 'stunned' || this.dead) {
      for (const p of this.trail) {
        const floor = this.ground(p.x, p.z) + 2.2;
        if (p.y > floor) p.y = Math.max(floor, p.y - 34 * dt);
      }
    }
    this.head.position.copy(this.headPos);
    const ahead = this.tmp.copy(this.headPos).sub(this.trail[2]);
    if (this.action === 'surface' || this.action === 'stunned') {
      // look at the player, not along the path
      const tilt = this.action === 'stunned' ? 0.1 : -0.35;
      this.head.rotation.set(tilt, this.heading, this.action === 'stunned' ? 1.2 : 0, 'YXZ');
    } else if (ahead.lengthSq() > 0.01) {
      this.head.lookAt(this.tmp.copy(this.headPos).add(ahead));
    }
    this.jawOpen = Math.max(0, this.jawOpen - dt * 1.5);
    const open = Math.max(this.jawOpen, this.action === 'breach' ? 0.9 : this.action === 'surface' ? 0.35 + 0.2 * Math.sin(g.elapsed * 3) : 0.1);
    for (const j of this.jaws) {
      const a = j.userData.a as number;
      j.rotation.set(-Math.sin(a) * open * 0.7, Math.cos(a) * open * 0.7, 0);
    }
    this.mawMat.emissiveIntensity = 3 + open * 6;

    const up = this.exposed ? 1 : 0;
    this.tailUp += (up - this.tailUp) * (1 - Math.exp(-2.5 * dt));
    const per = Math.round(SPACING / STEP);
    for (let i = 0; i < this.segs.length; i++) {
      const seg = this.segs[i];
      const at = this.trail[Math.min(this.trail.length - 1, (i + 1) * per)];
      const toward = this.trail[Math.min(this.trail.length - 1, (i + 1) * per - 2)];
      seg.position.copy(at);
      // the last few segments leave the path and stand up out of the sand
      const fromEnd = this.segs.length - 1 - i;
      if (fromEnd < 4 && this.tailUp > 0.01) {
        const h = (3 - fromEnd) * 4.4 - 6 + Math.sin(g.elapsed * 2 + fromEnd) * 0.8;
        const stalk = this.tmp.set(this.tailAt.x + Math.sin(g.elapsed * 1.7) * fromEnd * 0.5, this.tailAt.y + h * this.tailUp - (1 - this.tailUp) * 14, this.tailAt.z);
        seg.position.copy(stalk);
        seg.rotation.set(Math.PI / 2, 0, 0);
        continue;
      }
      if (toward.distanceToSquared(at) > 0.0001) seg.lookAt(toward);
    }
    this.reactorMat.emissiveIntensity = 4 + this.tailUp * 6 + Math.sin(g.elapsed * 6) * 1.5;
  }

  dispose(): void {
    const scene = this.g.scene.scene;
    this.mark.dispose(scene);
    this.landMark.dispose(scene);
    for (const m of this.pool) m.dispose(scene);
    for (const m of this.mortars) {
      scene.remove(m.mesh);
      m.mark.dispose(scene);
    }
    scene.remove(this.mound);
    this.shock.dispose();
    super.dispose();
  }
}

export function createLeviathan(g: Game): BossLike {
  return new Leviathan(g);
}
