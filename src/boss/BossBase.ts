// Shared plumbing for the bosses after TYPHON: hittable parts, damage routing,
// phase thresholds, the death sequence, and the ground telegraphs (target
// circles, shockwave rings) they all draw with. Their models are built in code.
import * as THREE from 'three/webgpu';
import { addComponent, addEntity, hasComponent, removeEntity } from 'bitecs';
import { t as tr } from '../i18n';
import { Hittable, Transform, Velocity, type DamageTypeId } from '../components';
import { clearance } from '../systems/movement';
import { damagePlayer } from '../systems/combat';
import { spawnExplosion } from '../systems/render';
import type { BossLike, Game } from '../game/types';

export interface Part {
  eid: number;
  kind: string;
  index: number;
  hp: number;
  radius: number;
  /** Writes the part's world position. */
  at: (out: THREE.Vector3) => THREE.Vector3;
}

export interface Hints {
  /** Autopilot: be airborne now / dash now / seconds until a deflectable hit lands. */
  jump?: boolean;
  dash?: boolean;
  deflectIn?: number;
  /** Part to shoot, and the range to hold. */
  aim?: number;
  prefer?: number;
}

/** Flat additive disc on the ground: "something lands here". */
export class GroundMark {
  readonly mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  constructor(scene: THREE.Scene, color = new THREE.Color(3.2, 0.3, 0.12)) {
    this.mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), this.mat);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(0.72, 32).rotateX(-Math.PI / 2), this.mat.clone());
    (fill.material as THREE.MeshBasicMaterial).opacity = 0;
    this.mesh.add(fill);
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  /** `k` 0..1 = how close to landing. */
  show(x: number, y: number, z: number, radius: number, k: number): void {
    this.mesh.visible = true;
    this.mesh.position.set(x, y + 0.5, z);
    this.mesh.scale.set(radius, 1, radius);
    this.mat.opacity = 0.35 + 0.35 * Math.sin(k * 40) * k + 0.2 * k;
    ((this.mesh.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.08 + 0.3 * k;
  }
  hide(): void {
    this.mesh.visible = false;
  }
  dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh);
  }
}

/** Expanding ring along the ground; hurts unless you are in the air or dashing. */
export class Shockwave {
  readonly mesh: THREE.Mesh;
  radius = -1;
  private hit = false;
  private center = new THREE.Vector3();
  private speed = 30;
  private range = 80;
  private damage = 60;
  constructor(private g: Game, color = new THREE.Color(4, 1.6, 0.5)) {
    this.mesh = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.035, 6, 72).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.mesh.visible = false;
    g.scene.scene.add(this.mesh);
  }
  start(center: THREE.Vector3, speed: number, range: number, damage: number): void {
    this.center.copy(center);
    this.speed = speed;
    this.range = range;
    this.damage = damage;
    this.radius = 4;
    this.hit = false;
  }
  get active(): boolean {
    return this.radius >= 0;
  }
  /** Distance from the ring to the player (negative = already passed). */
  gap(): number {
    const p = this.g.player.eid;
    return Math.hypot(Transform.x[p] - this.center.x, Transform.z[p] - this.center.z) - this.radius;
  }
  update(dt: number): void {
    if (this.radius < 0) return;
    const g = this.g;
    this.radius += this.speed * dt;
    if (!this.hit && Math.abs(this.gap()) < 3.2 && clearance(g) < 2.6 && g.player.iframes <= 0) {
      this.hit = true;
      damagePlayer(g, this.damage);
      g.bodies.get(g.player.eid)?.applyImpulse({ x: 0, y: 24, z: 0 }, true);
    }
    this.mesh.visible = true;
    this.mesh.position.set(this.center.x, this.center.y + 0.8, this.center.z);
    this.mesh.scale.set(this.radius, 12, this.radius);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.radius / this.range);
    if (this.radius > this.range) {
      this.radius = -1;
      this.mesh.visible = false;
    }
  }
  dispose(): void {
    this.g.scene.scene.remove(this.mesh);
  }
}

export function steel(color: number, rough = 0.55, metal = 0.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true });
}

export function glow(color: THREE.Color | number, intensity = 4): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color as number);
  return new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: intensity, roughness: 0.4 });
}

export abstract class BossBase implements BossLike {
  abstract readonly name: string;
  hp: number;
  readonly hpMax: number;
  phase = 1;
  dead = false;

  protected parts = new Map<number, Part>();
  protected root = new THREE.Group();
  protected pos = new THREE.Vector3();
  protected yaw = 0;
  protected action = 'idle';
  protected actionTime = 0;
  protected dying = 0;
  private burst = 0;
  private fresh = new Set<number>();
  private tmpV = new THREE.Vector3();

  /** HP fractions where phases 2 and 3 begin. */
  protected abstract marks: [number, number];

  constructor(protected g: Game, hp: number) {
    this.hpMax = hp;
    this.hp = hp;
    g.scene.scene.add(this.root);
  }

  // ---------- for subclasses ----------

  protected abstract multiplier(part: Part, kind: DamageTypeId): number;
  protected abstract partLabel(part: Part): string;
  protected abstract status(): string;
  protected abstract tick(dt: number): void;
  protected abstract center(out: THREE.Vector3): THREE.Vector3;
  protected onBreak(_part: Part, _pos: THREE.Vector3): void {}
  /** Share of damage to a breakable part that also comes off the boss. */
  protected share(_part: Part): number {
    return 0.5;
  }
  protected onPhase(_n: number): void {}
  protected onDeath(): void {}
  protected hints(): Hints {
    return {};
  }
  protected extra(): Record<string, unknown> {
    return {};
  }
  /** True for parts that take no damage right now (e.g. buried). */
  protected hidden(_part: Part): boolean {
    return false;
  }
  protected order(): string[] {
    return [];
  }
  get exposed(): boolean {
    return false;
  }

  protected setAction(a: string): void {
    this.action = a;
    this.actionTime = 0;
  }

  protected addPart(kind: string, index: number, radius: number, hp: number, at: Part['at']): Part {
    const g = this.g;
    const eid = addEntity(g.world);
    addComponent(g.world, Transform, eid);
    addComponent(g.world, Hittable, eid);
    addComponent(g.world, Velocity, eid);
    Velocity.x[eid] = Velocity.y[eid] = Velocity.z[eid] = 0;
    this.fresh.add(eid);
    Hittable.radius[eid] = radius;
    Hittable.yOff[eid] = 0;
    const part: Part = { eid, kind, index, hp, radius, at };
    this.parts.set(eid, part);
    return part;
  }

  protected removePart(part: Part): void {
    this.parts.delete(part.eid);
    if (hasComponent(this.g.world, Hittable, part.eid)) removeEntity(this.g.world, part.eid);
    if (this.g.player.lock === part.eid) this.g.player.lock = -1;
  }

  protected find(kind: string, index = 0): Part | undefined {
    for (const p of this.parts.values()) if (p.kind === kind && p.index === index) return p;
    return undefined;
  }

  protected ground(x: number, z: number): number {
    return this.g.arena!.groundHeight(x, z);
  }

  protected player(out: THREE.Vector3): THREE.Vector3 {
    const e = this.g.player.eid;
    return out.set(Transform.x[e], Transform.y[e], Transform.z[e]);
  }

  /** Hurt the player if within `radius` (horizontally) of a point and not dashing through. */
  protected strike(x: number, z: number, radius: number, damage: number, maxHeight = 999): boolean {
    const g = this.g;
    const e = g.player.eid;
    if (Math.hypot(Transform.x[e] - x, Transform.z[e] - z) > radius) return false;
    if (g.player.iframes > 0 || clearance(g) > maxHeight) return false;
    damagePlayer(g, damage);
    return true;
  }

  protected hurt(amount: number): void {
    if (this.dead) return;
    this.hp -= amount;
    if (this.hp <= 0) this.die();
  }

  // ---------- BossLike ----------

  owns(eid: number): boolean {
    return this.parts.has(eid);
  }

  label(eid: number): string {
    const p = this.parts.get(eid);
    return p ? this.partLabel(p) : '';
  }

  lockTargets(): number[] {
    const list: number[] = [];
    const seen = new Set<string>();
    for (const kind of this.order()) {
      seen.add(kind);
      for (const p of this.parts.values()) if (p.kind === kind && !this.hidden(p)) list.push(p.eid);
    }
    for (const p of this.parts.values()) if (!seen.has(p.kind) && !this.hidden(p)) list.push(p.eid);
    return list;
  }

  damagePart(eid: number, dmg: number, kind: DamageTypeId, pos: THREE.Vector3): number {
    const part = this.parts.get(eid);
    if (!part || this.dead || this.hidden(part)) return 0;
    const dealt = dmg * this.multiplier(part, kind);
    if (dealt <= 0) return 0;
    if (part.hp > 0) {
      part.hp -= dealt;
      this.hp -= dealt * this.share(part);
      if (part.hp <= 0) {
        spawnExplosion(this.g, pos.clone(), 2.2);
        this.g.sfx.play('explosion');
        this.g.fx.shake(0.3);
        this.removePart(part);
        this.onBreak(part, pos);
      }
    } else {
      this.hp -= dealt;
    }
    if (this.hp <= 0) this.die();
    return dealt;
  }

  update(dt: number): void {
    const g = this.g;
    this.actionTime += dt;
    if (!this.dead) {
      const frac = this.hp / this.hpMax;
      if (this.phase === 1 && frac <= this.marks[0]) {
        this.phase = 2;
        this.onPhase(2);
      }
      if (this.phase === 2 && frac <= this.marks[1]) {
        this.phase = 3;
        this.onPhase(3);
      }
    } else {
      // the wreck cooks off
      this.dying += dt;
      this.burst -= dt;
      if (this.burst <= 0 && this.dying < 4) {
        this.burst = 0.18;
        const p = this.center(this.tmpV).clone();
        p.add(new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.3) * 8, (Math.random() - 0.5) * 12));
        spawnExplosion(g, p, 1.2 + Math.random() * 1.8);
        if (Math.random() < 0.4) g.sfx.play('explosion', 0.6);
      }
      if (this.dying > 2.4 && this.dying - dt <= 2.4) {
        spawnExplosion(g, this.center(this.tmpV).clone(), 7);
        g.fx.flash(1, 1.2);
        g.fx.shake(1);
        g.sfx.play('megabeam');
        this.root.visible = false;
      }
    }
    this.tick(dt);
    this.root.updateMatrixWorld(true);
    const p = this.tmpV;
    for (const part of this.parts.values()) {
      part.at(p);
      const e = part.eid;
      const y = this.hidden(part) ? Math.max(p.y, this.ground(p.x, p.z) + 1) : p.y;
      // smoothed velocity, for the player's lead computer; none on the first frame or across a teleport
      const jump = Math.hypot(p.x - Transform.x[e], y - Transform.y[e], p.z - Transform.z[e]);
      if (this.fresh.delete(e) || dt <= 0 || jump > 8) {
        Velocity.x[e] = Velocity.y[e] = Velocity.z[e] = 0;
      } else {
        const k = Math.min(1, dt * 8);
        Velocity.x[e] += ((p.x - Transform.x[e]) / dt - Velocity.x[e]) * k;
        Velocity.y[e] += ((y - Transform.y[e]) / dt - Velocity.y[e]) * k;
        Velocity.z[e] += ((p.z - Transform.z[e]) / dt - Velocity.z[e]) * k;
      }
      Transform.x[part.eid] = p.x;
      // a buried or vanished part keeps a spot on the surface, so a lock follows it (it takes no damage)
      Transform.y[part.eid] = this.hidden(part) ? Math.max(p.y, this.ground(p.x, p.z) + 1) : p.y;
      Transform.z[part.eid] = p.z;
    }
    // the lock picks itself up: at the start, after a part breaks, and off a part that has gone to ground
    if (!this.dead) {
      const cur = this.parts.get(g.player.lock);
      if (g.player.lock < 0 || (cur && this.hidden(cur))) {
        const next = this.lockTargets()[0];
        if (next !== undefined) g.player.lock = next;
      }
    }
    g.hud.setBoss({ name: this.name, hp: Math.max(0, this.hp) / this.hpMax, status: this.dead ? '' : this.status(), marks: this.marks });
  }

  protected die(): void {
    if (this.dead) return;
    const g = this.g;
    this.hp = 0;
    this.dead = true;
    this.setAction('dying');
    for (const p of [...this.parts.values()]) this.removePart(p);
    g.player.lock = -1;
    g.sfx.play('groan');
    g.hud.showBanner(tr('{name} DESTROYED', { name: this.name }), 4000);
    this.onDeath();
  }

  debug(): Record<string, unknown> {
    const h = this.hints();
    return {
      hp: this.hp, hpMax: this.hpMax, phase: this.phase, dead: this.dead, action: this.action, actionTime: this.actionTime,
      x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw, exposed: this.exposed, barrierUp: false, sweepAngle: 0, ringRadius: -1,
      parts: [...this.parts.values()].map((p) => ({ eid: p.eid, kind: p.kind, index: p.index, hp: p.hp, hidden: this.hidden(p) })),
      hints: h,
      ...this.extra(),
    };
  }

  dispose(): void {
    this.g.scene.scene.remove(this.root);
    this.g.hud.setBoss(null);
  }
}
