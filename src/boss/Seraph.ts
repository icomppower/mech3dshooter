// SERAPH, the Halo: a flying ring gunship. It never touches the ground unless
// you make it.
//   1 Vigil       orbits overhead, feather volleys, lances called down on marked ground
//   2 Wheel       drops low and spins a wheel of beam spokes: jump them or dash through
//   3 Falling star dive-bombs a marked circle, then sits stunned in its own crater
// Weak points: the four wings (break two and it falls out of the sky), and the
// core, which only takes real damage while it is grounded or spinning the wheel.
import * as THREE from 'three/webgpu';
import { t as tr } from '../i18n';
import { DamageType, Transform, Velocity, type DamageTypeId } from '../components';
import { clearance } from '../systems/movement';
import { damagePlayer, spawnProjectile } from '../systems/combat';
import { spawnBeamFlash, spawnExplosion } from '../systems/render';
import type { BossLike, Game } from '../game/types';
import { BossBase, GroundMark, Shockwave, glow, steel, type Hints, type Part } from './BossBase';

export const SERAPH = {
  hp: 48000,
  marks: [0.65, 0.3] as [number, number],
  height: 24,
  orbitRadius: 54,
  orbitSpeed: 0.2,
  volley: { interval: 2.4, damage: 8, speed: 92 },
  lance: { interval: 9, count: 6, telegraph: 1.4, radius: 7, damage: 50 },
  wheel: { interval: 22, telegraph: 2, duration: 9, spin: 0.5, length: 85, width: 4, damage: 60, jump: 4.5 },
  dive: { interval: 13, telegraph: 1.8, radius: 15, damage: 100, rest: 4.5 },
  wing: { hp: 1300, toGround: 2, groundTime: 4.5 },
  mult: { coreShielded: 0.3, coreExposed: 1.6, wing: 1, explosiveVsWing: 1.6 },
};

interface Lance {
  x: number;
  z: number;
  t: number;
  mark: GroundMark;
}

export class Seraph extends BossBase {
  readonly name = 'SERAPH';
  protected marks = SERAPH.marks;

  private body = new THREE.Group();
  private wings: THREE.Group[] = [];
  private wingAlive = [true, true, true, true];
  private wingsBroken = 0;
  private cage: THREE.Mesh[] = [];
  private coreMat: THREE.MeshStandardMaterial;
  private spokes: THREE.Mesh[] = [];
  private spokeHit = [0, 0, 0, 0];
  private wheelAngle = 0;
  private height = SERAPH.height;
  private heightTarget = SERAPH.height;
  private theta = Math.PI / 2;
  private volleyTimer = 3;
  private lanceTimer = 6;
  private wheelTimer = 8;
  private diveTimer = 6;
  private lances: Lance[] = [];
  private pool: GroundMark[] = [];
  private diveMark: GroundMark;
  private diveAt = new THREE.Vector3();
  private shock: Shockwave;
  private flap = 0;
  private volleyFlip = 0;

  constructor(g: Game) {
    super(g, SERAPH.hp);
    const hull = steel(0x232b44, 0.5, 0.7);
    const white = steel(0xd9dee8, 0.45, 0.4);
    const trim = glow(new THREE.Color(0.25, 0.9, 1.4), 3);
    this.coreMat = glow(new THREE.Color(1.0, 0.75, 0.35), 5);

    this.body.add(new THREE.Mesh(new THREE.TorusGeometry(9, 1.0, 6, 28).rotateX(Math.PI / 2), hull));
    this.body.add(new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.16, 6, 40).rotateX(Math.PI / 2), trim));
    this.body.add(new THREE.Mesh(new THREE.IcosahedronGeometry(3, 1), this.coreMat));
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4 + i * 0.9, 0.22, 5, 24), white);
      this.cage.push(ring);
      this.body.add(ring);
    }
    // struts from the core to the halo
    for (let i = 0; i < 4; i++) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 4.2), hull);
      const a = (i * Math.PI) / 2;
      strut.position.set(Math.cos(a) * 6.6, 0, Math.sin(a) * 6.6);
      strut.rotation.y = -a + Math.PI / 2;
      this.body.add(strut);
    }
    // wings: long blades hinged on the halo
    const blade = new THREE.ConeGeometry(1.7, 13, 4).rotateZ(-Math.PI / 2).translate(6.5, 0, 0).scale(1, 0.22, 1);
    const edge = new THREE.BoxGeometry(11, 0.12, 0.25).translate(6, 0.3, 0);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const hinge = new THREE.Group();
      hinge.position.set(Math.cos(a) * 9.6, 0, -Math.sin(a) * 9.6);
      hinge.rotation.y = a;
      hinge.add(new THREE.Mesh(blade, white), new THREE.Mesh(edge, trim));
      this.wings.push(hinge);
      this.body.add(hinge);
      this.addWing(i);
    }
    this.root.add(this.body);
    this.root.traverse((o) => {
      o.castShadow = true;
    });
    this.addPart('core', 0, 4.2, 0, (out) => this.body.getWorldPosition(out));

    // wheel spokes
    const scene = g.scene.scene;
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.PlaneGeometry(SERAPH.wheel.width, SERAPH.wheel.length).rotateX(-Math.PI / 2).translate(0, 0, SERAPH.wheel.length / 2 + 6);
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.6, 3.6), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const spoke = new THREE.Mesh(geo, mat);
      spoke.visible = false;
      spoke.renderOrder = 5;
      this.spokes.push(spoke);
      scene.add(spoke);
    }
    for (let i = 0; i < 8; i++) this.pool.push(new GroundMark(scene, new THREE.Color(0.5, 2.4, 3.4)));
    this.diveMark = new GroundMark(scene);
    this.shock = new Shockwave(g, new THREE.Color(0.8, 2.6, 4));

    this.pos.set(0, 0, -70);
    this.place(0);
  }

  private addWing(i: number): void {
    this.wingAlive[i] = true;
    this.wings[i].visible = true;
    this.addPart('wing', i, 3.4, SERAPH.wing.hp, (out) => this.wings[i].localToWorld(out.set(5, 0, 0)));
  }

  // ---------- BossBase ----------

  get exposed(): boolean {
    return this.action === 'grounded' || this.action === 'crash' || this.action === 'wheel';
  }

  protected order(): string[] {
    return this.exposed ? ['core', 'wing'] : ['wing', 'core'];
  }

  protected multiplier(part: Part, kind: DamageTypeId): number {
    const M = SERAPH.mult;
    if (part.kind === 'core') return this.exposed ? M.coreExposed : M.coreShielded;
    return kind === DamageType.Explosive ? M.explosiveVsWing : M.wing;
  }

  protected partLabel(part: Part): string {
    if (part.kind === 'wing') return tr('WING {n}', { n: part.index + 1 });
    return this.exposed ? tr('CORE — EXPOSED') : tr('CORE — HALO FIELD');
  }

  protected status(): string {
    if (this.action === 'crash') return tr('GROUNDED — CORE EXPOSED');
    if (this.action === 'grounded') return tr('STUNNED — CORE EXPOSED');
    if (this.action === 'wheelWarn' || this.action === 'wheel') return tr('WHEEL OF BLADES — JUMP THE SPOKES');
    if (this.action === 'diveWarn' || this.action === 'dive') return tr('FALLING STAR — GET CLEAR');
    return [tr('PHASE 1 — VIGIL'), tr('PHASE 2 — WHEEL'), tr('PHASE 3 — FALLING STAR')][this.phase - 1];
  }

  protected center(out: THREE.Vector3): THREE.Vector3 {
    return this.body.getWorldPosition(out);
  }

  protected onBreak(part: Part): void {
    if (part.kind !== 'wing') return;
    this.wingAlive[part.index] = false;
    this.wings[part.index].visible = false;
    this.wingsBroken += 1;
    if (this.wingsBroken >= SERAPH.wing.toGround && this.action !== 'crash') {
      this.endAttack();
      this.setAction('crash');
      this.heightTarget = 5;
      this.g.hud.showTaunt(tr("It's falling! Hit the core!"), 3000);
      this.g.sfx.play('groan');
    }
  }

  protected onPhase(n: number): void {
    const g = this.g;
    if (n === 2) {
      this.wheelTimer = 2;
      g.hud.showWarning(tr('HALO DESCENDING'), 3000);
      g.hud.showTaunt(tr('It is coming down — watch the blades!'), 4000);
    } else {
      this.diveTimer = 3;
      g.hud.showWarning(tr('SERAPH ENRAGED'), 3000);
      g.hud.showTaunt(tr('It is going to ram us! Keep moving!'), 4000);
    }
    g.sfx.play('alarm');
  }

  protected onDeath(): void {
    this.endAttack();
    this.heightTarget = 4;
  }

  protected hints(): Hints {
    const g = this.g;
    const e = g.player.eid;
    const px = Transform.x[e];
    const pz = Transform.z[e];
    let jump = false;
    let dash = false;
    if (this.action === 'wheel') {
      const bearing = Math.atan2(px - this.pos.x, pz - this.pos.z);
      for (let i = 0; i < 4; i++) {
        if (!this.wingAlive[i]) continue;
        let d = this.wheelAngle + (i * Math.PI) / 2 - bearing;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (d > -0.32 && d < 0.08) jump = true;
      }
    }
    if (this.shock.active && this.shock.gap() > -2 && this.shock.gap() < 9) jump = true;
    for (const l of this.lances) if (l.t < 0.45 && Math.hypot(l.x - px, l.z - pz) < SERAPH.lance.radius + 1) dash = true;
    if (this.action === 'diveWarn' && SERAPH.dive.telegraph * g.difficulty.telegraph - this.actionTime < 0.55 && Math.hypot(this.diveAt.x - px, this.diveAt.z - pz) < SERAPH.dive.radius + 2) dash = true;
    const aim = this.exposed ? this.find('core')?.eid : [...this.parts.values()].find((p) => p.kind === 'wing')?.eid ?? this.find('core')?.eid;
    return { jump, dash, aim, prefer: this.exposed ? 34 : 50 };
  }

  protected extra(): Record<string, unknown> {
    return { height: this.height, wings: this.wingAlive.filter(Boolean).length, lances: this.lances.length, wheelAngle: this.wheelAngle, shock: this.shock.radius };
  }

  private endAttack(): void {
    for (const s of this.spokes) s.visible = false;
    this.diveMark.hide();
  }

  // ---------- behaviour ----------

  protected tick(dt: number): void {
    const g = this.g;
    const S = SERAPH;
    const tele = g.difficulty.telegraph;
    const P = this.player(new THREE.Vector3());
    const rage = this.phase === 3 ? 1 - Math.max(0, this.hp / this.hpMax) / S.marks[1] : 0;
    this.shock.update(dt);
    this.updateLances(dt);

    if (!this.dead && this.action === 'idle') {
      this.heightTarget = S.height;
      this.lanceTimer -= dt;
      this.wheelTimer -= dt;
      this.diveTimer -= dt;
      this.volleyTimer -= dt;
      if (this.phase === 3 && this.diveTimer <= 0) {
        this.diveTimer = S.dive.interval * (1 - rage * 0.35);
        this.setAction('diveWarn');
        g.sfx.play('bossCharge', 0.8);
      } else if (this.phase >= 2 && this.wheelTimer <= 0) {
        this.wheelTimer = S.wheel.interval;
        this.setAction('wheelWarn');
        this.heightTarget = 9;
        this.wheelAngle = Math.atan2(P.x - this.pos.x, P.z - this.pos.z) + Math.PI / 4;
        g.hud.showWarning(tr('WHEEL OF BLADES'), S.wheel.telegraph * tele * 1000);
        g.sfx.play('bossCharge', 0.8);
      } else if (this.lanceTimer <= 0) {
        this.lanceTimer = S.lance.interval * (1 - rage * 0.3);
        this.callLances(P, S.lance.count + (this.phase - 1));
      }
      if (this.volleyTimer <= 0) {
        this.volleyTimer = S.volley.interval - (this.phase - 1) * 0.35;
        this.volley(P);
      }
    }

    let fly = !this.dead;
    switch (this.action) {
      case 'wheelWarn': {
        fly = false;
        this.layWheel(0.18 + 0.12 * Math.sin(this.actionTime * 20));
        if (this.actionTime >= S.wheel.telegraph * tele) {
          this.setAction('wheel');
          g.sfx.play('bossBeam');
        }
        break;
      }
      case 'wheel': {
        fly = false;
        this.wheelAngle += S.wheel.spin * (1 + rage * 0.5) * dt;
        this.layWheel(0.85 + Math.random() * 0.15);
        this.hitWheel(dt, P);
        g.fx.shake(0.03);
        if (this.actionTime >= S.wheel.duration) {
          this.endAttack();
          this.setAction('idle');
        }
        break;
      }
      case 'diveWarn': {
        fly = false;
        const w = S.dive.telegraph * tele;
        const k = this.actionTime / w;
        // track the player for the first 60%, then the spot is fixed
        if (k < 0.6) this.diveAt.set(P.x, this.ground(P.x, P.z), P.z);
        this.diveMark.show(this.diveAt.x, this.diveAt.y, this.diveAt.z, S.dive.radius, k);
        this.heightTarget = 46;
        this.pos.x += (this.diveAt.x - this.pos.x) * Math.min(1, dt * 3);
        this.pos.z += (this.diveAt.z - this.pos.z) * Math.min(1, dt * 3);
        if (this.actionTime >= w) this.setAction('dive');
        break;
      }
      case 'dive': {
        fly = false;
        this.pos.x = this.diveAt.x;
        this.pos.z = this.diveAt.z;
        this.height = Math.max(4, this.height - 190 * dt);
        this.heightTarget = 4;
        if (this.height <= 4) {
          this.diveMark.hide();
          spawnExplosion(g, this.diveAt.clone(), 5);
          g.fx.impact(this.diveAt, 'stomp', 4);
          g.fx.impact(this.diveAt, 'blast', 2.4);
          g.arena?.blast(this.diveAt, 3.5);
          g.fx.shake(0.8);
          g.fx.flash(0.35, 0.3);
          g.sfx.play('stomp');
          if (this.strike(this.diveAt.x, this.diveAt.z, S.dive.radius, S.dive.damage)) {
            g.bodies.get(g.player.eid)?.applyImpulse({ x: 0, y: 30, z: 0 }, true);
          }
          this.shock.start(this.diveAt, 34, 80, 45);
          this.setAction('grounded');
          g.hud.showTaunt(tr('It is stuck — hit the core!'), 2500);
        }
        break;
      }
      case 'grounded':
        fly = false;
        if (this.actionTime >= S.dive.rest) this.setAction('idle');
        break;
      case 'crash':
        fly = false;
        if (this.actionTime >= S.wing.groundTime) {
          // new wings, back into the sky
          this.wingsBroken = 0;
          for (let i = 0; i < 4; i++) if (!this.wingAlive[i]) this.addWing(i);
          this.setAction('idle');
          g.sfx.play('groan', 0.6);
        }
        break;
      default:
        break;
    }

    // ---- flight: circle the player, face them ----
    if (fly) {
      this.theta += S.orbitSpeed * (1 + rage) * dt;
      const tx = P.x + Math.cos(this.theta) * S.orbitRadius;
      const tz = P.z + Math.sin(this.theta) * S.orbitRadius;
      const r = Math.hypot(tx, tz);
      const k = r > 120 ? 120 / r : 1;
      this.pos.x += (tx * k - this.pos.x) * Math.min(1, dt * 0.9);
      this.pos.z += (tz * k - this.pos.z) * Math.min(1, dt * 0.9);
    }
    let d = Math.atan2(P.x - this.pos.x, P.z - this.pos.z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (!this.dead && this.action !== 'wheel') this.yaw += d * Math.min(1, dt * 2);
    if (this.action === 'wheel') this.yaw = this.wheelAngle - Math.PI / 4;
    this.place(dt);
  }

  private place(dt: number): void {
    const g = this.g;
    const down = this.action === 'crash' || this.action === 'grounded' || this.dead;
    if (this.action !== 'dive') this.height += (this.heightTarget - this.height) * (1 - Math.exp(-(down ? 4 : 1.6) * dt));
    this.pos.y = this.ground(this.pos.x, this.pos.z);
    const bob = down ? 0 : Math.sin(g.elapsed * 1.4) * 0.8;
    this.body.position.set(this.pos.x, this.pos.y + this.height + bob, this.pos.z);
    this.body.rotation.set(down ? 0.22 : 0.06 * Math.sin(g.elapsed * 0.8), this.yaw, down ? 0.3 : 0, 'YXZ');
    this.flap += dt * (down ? 0 : 2.2);
    for (let i = 0; i < 4; i++) this.wings[i].rotation.z = down ? -0.5 : 0.18 + Math.sin(this.flap + i * 1.4) * 0.14;
    this.cage[0].rotation.set(g.elapsed * 1.1, g.elapsed * 0.7, 0);
    this.cage[1].rotation.set(0, g.elapsed * -0.9, g.elapsed * 1.3);
    let e = 4 + Math.sin(g.elapsed * 5) * 1;
    if (this.exposed) e += 6;
    if (this.action === 'wheelWarn' || this.action === 'diveWarn') e += 14 * Math.min(1, this.actionTime);
    this.coreMat.emissiveIntensity = e;
  }

  private volley(P: THREE.Vector3): void {
    const g = this.g;
    const e = g.player.eid;
    let fired = false;
    for (let i = 0; i < 4; i++) {
      if (!this.wingAlive[i]) continue;
      const origin = this.wings[i].localToWorld(new THREE.Vector3(11, 0, 0));
      const lead = origin.distanceTo(P) / SERAPH.volley.speed;
      const target = new THREE.Vector3(
        P.x + Velocity.x[e] * lead * 0.85,
        P.y + 0.6,
        P.z + Velocity.z[e] * lead * 0.85,
      );
      // wings alternate: one leads you, the next fires straight at you
      const at = i % 2 === this.volleyFlip ? target : new THREE.Vector3(P.x + (Math.random() - 0.5) * 4, P.y + 0.6, P.z + (Math.random() - 0.5) * 4);
      spawnProjectile(g, origin, at.sub(origin).normalize(), {
        speed: SERAPH.volley.speed, damage: SERAPH.volley.damage, range: 320, splash: 0, fromPlayer: false, kind: 'beam', color: 0x58e0ff, scale: 2,
      });
      fired = true;
    }
    this.volleyFlip = 1 - this.volleyFlip;
    if (fired) g.sfx.play('rifle', 0.25);
  }

  private callLances(P: THREE.Vector3, count: number): void {
    const g = this.g;
    const e = g.player.eid;
    const w = SERAPH.lance.telegraph * g.difficulty.telegraph;
    for (let i = 0; i < count && this.pool.length > 0; i++) {
      // one on the player, the rest where they might run to
      const a = Math.random() * Math.PI * 2;
      const r = i === 0 ? 0 : 8 + Math.random() * 10;
      const x = P.x + Velocity.x[e] * (i === 1 ? w * 0.8 : 0) + Math.cos(a) * r;
      const z = P.z + Velocity.z[e] * (i === 1 ? w * 0.8 : 0) + Math.sin(a) * r;
      this.lances.push({ x, z, t: w + i * 0.12, mark: this.pool.pop()! });
    }
    g.sfx.play('lock', 0.8);
  }

  private updateLances(dt: number): void {
    const g = this.g;
    const S = SERAPH.lance;
    const w = S.telegraph * g.difficulty.telegraph;
    for (let i = this.lances.length - 1; i >= 0; i--) {
      const l = this.lances[i];
      l.t -= dt;
      const y = this.ground(l.x, l.z);
      if (l.t > 0 && !this.dead) {
        l.mark.show(l.x, y, l.z, S.radius, Math.max(0, 1 - l.t / w));
        continue;
      }
      l.mark.hide();
      this.pool.push(l.mark);
      this.lances.splice(i, 1);
      if (this.dead) continue;
      const at = new THREE.Vector3(l.x, y, l.z);
      spawnBeamFlash(g, new THREE.Vector3(l.x, y + 140, l.z), at, 2.6, 0x7fe8ff, 0.45);
      spawnExplosion(g, at.clone().setY(y + 1), 2.2);
      g.fx.impact(at, 'megabeam', 1.5);
      g.sfx.play('explosion', 0.5);
      if (this.strike(l.x, l.z, S.radius, S.damage)) g.fx.shake(0.3);
    }
  }

  private layWheel(opacity: number): void {
    for (let i = 0; i < 4; i++) {
      const s = this.spokes[i];
      s.visible = this.wingAlive[i];
      s.position.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
      s.rotation.y = this.wheelAngle + (i * Math.PI) / 2;
      (s.material as THREE.MeshBasicMaterial).opacity = opacity;
    }
  }

  private hitWheel(dt: number, P: THREE.Vector3): void {
    const g = this.g;
    const S = SERAPH.wheel;
    const rx = P.x - this.pos.x;
    const rz = P.z - this.pos.z;
    for (let i = 0; i < 4; i++) {
      this.spokeHit[i] -= dt;
      if (!this.wingAlive[i] || this.spokeHit[i] > 0) continue;
      const a = this.wheelAngle + (i * Math.PI) / 2;
      const along = rx * Math.sin(a) + rz * Math.cos(a);
      const lateral = Math.abs(rx * Math.cos(a) - rz * Math.sin(a));
      if (along < 6 || along > S.length + 6 || lateral > S.width / 2 + 0.8) continue;
      if (clearance(g) > S.jump || g.player.iframes > 0) continue;
      this.spokeHit[i] = 1.2;
      damagePlayer(g, S.damage);
      // scorch where it caught you
      g.fx.impact(new THREE.Vector3(P.x, this.ground(P.x, P.z), P.z), 'megabeam', 1.2);
    }
  }

  dispose(): void {
    const scene = this.g.scene.scene;
    for (const s of this.spokes) scene.remove(s);
    for (const m of this.pool) m.dispose(scene);
    for (const l of this.lances) l.mark.dispose(scene);
    this.diveMark.dispose(scene);
    this.shock.dispose();
    this.g.sfx.stop('bossCharge');
    super.dispose();
  }
}

export function createSeraph(g: Game): BossLike {
  return new Seraph(g);
}
