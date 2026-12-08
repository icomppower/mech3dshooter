// Debug autopilot, used as a balance oracle: it plays the boss fight through
// the same inputs a player has (keys injected into Input), so time-to-kill and
// damage taken can be measured headlessly. Not loaded into normal play paths
// beyond the #debug hook.
import { defineQuery } from 'bitecs';
import { Enemy, Health, Transform } from '../components';
import { CONST } from '../game/constants';
import type { Action, SpecialId } from '../systems/bindings';
import type { Game } from '../game/types';

interface BossDebug {
  hp: number; dead: boolean; action: string; actionTime: number; phase: number;
  x: number; z: number; yaw: number; exposed: boolean; barrierUp: boolean;
  sweepAngle: number; ringRadius: number;
  parts: { eid: number; kind: string; index: number; hp: number }[];
  /** Bosses after TYPHON tell the autopilot what a player would read off the screen. */
  hints?: { jump?: boolean; dash?: boolean; deflectIn?: number; aim?: number; prefer?: number };
}

const enemyQuery = defineQuery([Enemy]);

export class Bot {
  private strafe = 1;
  private strafeTimer = 0;
  private megaHold = false;
  private deflectPlanned = false;
  private deflectRoll = 0;
  private dashCooldown = 0;
  private lastX = 0;
  private lastZ = 0;
  private stuckTimer = 0;
  private hopTimer = 0;
  private backTimer = 0;

  constructor(private g: Game, private skill = 0.7) {}

  private key(action: Action, down: boolean): void {
    this.g.input.inject(this.g.bindings.keys[action], down);
  }

  private slot(id: SpecialId): Action {
    return this.g.bindings.slotAction(this.g.bindings.slots.indexOf(id));
  }

  private tap(action: Action): void {
    const code = this.g.bindings.keys[action];
    this.g.input.inject(code, false);
    this.g.input.inject(code, true);
  }

  /** Campaign, before the boss: wade into the crowd, chase captains, grab what drops. */
  private campaignStep(dt: number): void {
    const g = this.g;
    const P = g.player;
    const c = g.campaign!;
    const h = c.horde;
    const e = P.eid;
    const px = Transform.x[e];
    const pz = Transform.z[e];
    this.dashCooldown -= dt;
    const distTo = (eid: number) => Math.hypot(Transform.x[eid] - px, Transform.z[eid] - pz);
    const near = h.nearest(px, pz, 400);
    const captain = c.captain();
    let lock = captain >= 0 && (near < 0 || distTo(near) > 6 || distTo(captain) < 12) ? captain : near;
    if (lock < 0) lock = captain;
    P.lock = lock;
    const crowd = h.countNear(px, pz, 7);

    // where to go: a nearby pickup, else the fight, else the next outpost
    let goal: { x: number; z: number } | null = c.pickups.nearest(px, pz, Health.hp[e] < Health.max[e] * 0.5 ? 40 : 16);
    let stopAt = 0.5;
    if (!goal && lock >= 0) {
      goal = { x: Transform.x[lock], z: Transform.z[lock] };
      stopAt = lock === captain ? 5 : 3.5;
    }
    if (!goal) goal = c.objective();
    let far = 0;
    if (goal) {
      far = Math.hypot(goal.x - px, goal.z - pz);
      const yaw = g.scene.camYaw;
      const dx = (goal.x - px) / (far || 1);
      const dz = (goal.z - pz) / (far || 1);
      const fwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
      const rgt = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
      const go = far > stopAt;
      this.key('forward', go && fwd > 0.3);
      this.key('back', go && fwd < -0.3);
      this.key('right', go && rgt > 0.3);
      this.key('left', go && rgt < -0.3);
      this.key('boost', far > 35 && P.boost > 40);
    }

    // stuck on wreckage: back off and hop
    this.stuckTimer += dt;
    if (this.stuckTimer >= 1) {
      if (Math.hypot(px - this.lastX, pz - this.lastZ) < 2.5 && far > 8) {
        this.backTimer = 0.7;
        if (P.boost > 30) this.hopTimer = 1.3;
      }
      this.lastX = px;
      this.lastZ = pz;
      this.stuckTimer = 0;
    }
    this.hopTimer -= dt;
    this.backTimer -= dt;
    if (this.backTimer > 0) {
      this.key('forward', false);
      this.key('back', true);
    }
    this.key('dash', this.hopTimer > 0);
    // surrounded and hurting: dash out
    if (crowd >= 7 && Health.hp[e] < Health.max[e] * 0.45 && this.dashCooldown <= 0 && P.dashCharges >= 1 && Math.random() < this.skill * 0.1) {
      this.tap('dash');
      this.dashCooldown = 1.5;
    }

    const cool = P.overheat <= 0 && P.venting <= 0;
    if (P.heat >= 76 && cool) this.tap('vent');
    const lockDist = lock >= 0 ? distTo(lock) : 999;
    if ((crowd > 0 || lockDist < 7.5) && P.saber <= 0) this.tap('saber');
    this.key('rifle', lock >= 0 && lockDist > 6 && lockDist < 90 && cool && P.heat < 70);
    if (lock >= 0 && lockDist > 12 && lockDist < 70 && cool && P.heat < 56 && P.bazookaCooldown <= 0 && (lock === captain || h.countNear(Transform.x[lock], Transform.z[lock], 8) >= 3)) this.tap('bazooka');
    if (P.cooldowns.missiles <= 0 && cool && (h.alive > 6 || captain >= 0)) this.tap(this.slot('missiles'));
    if (P.cooldowns.drones <= 0 && P.dronesTime <= 0 && h.alive > 4) this.tap(this.slot('drones'));
    if (P.ult >= 100 && P.overload <= 0 && (crowd >= 4 || captain >= 0)) this.tap(this.slot('overload'));
  }

  update(dt: number): void {
    const g = this.g;
    const P = g.player;
    const b = g.boss?.debug() as BossDebug | undefined;
    const all: Action[] = ['forward', 'back', 'left', 'right', 'boost', 'dash', 'rifle', 'bazooka', 'saber', 'vent'];
    if (!b || b.dead) {
      for (const a of all) this.key(a, false);
      if (g.campaign && !b) this.campaignStep(dt);
      return;
    }
    const e = P.eid;
    const px = Transform.x[e];
    const pz = Transform.z[e];
    const rx = px - b.x;
    const rz = pz - b.z;
    const dist = Math.hypot(rx, rz);
    const bearing = Math.atan2(rx, rz); // boss -> player
    this.dashCooldown -= dt;

    // ---- target selection: what a player would lock with E ----
    const pick = (kind: string) => b.parts.find((p) => p.kind === kind)?.eid ?? -1;
    let want = -1;
    if (b.barrierUp) want = pick('gen');
    else if (b.exposed) want = pick('core');
    else want = pick('knee');
    if (want < 0) want = pick('turret');
    if (want < 0) want = pick('core');
    if (b.hints) want = b.hints.aim ?? -1;
    // escort drones: shoot them down when beams are useless on the boss, or when they are close
    let droneTarget = -1;
    let droneDist = b.barrierUp ? 90 : 26;
    for (const d of enemyQuery(g.world)) {
      const dd = Math.hypot(Transform.x[d] - px, Transform.z[d] - pz);
      if (dd < droneDist) {
        droneDist = dd;
        droneTarget = d;
      }
    }
    const onDrone = droneTarget >= 0;
    if (onDrone) want = droneTarget;
    P.lock = want;

    // ---- movement: circle at range; in the barrier phase get round the back ----
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 5 + Math.random() * 4;
      if (!b.barrierUp) this.strafe = -this.strafe;
      this.strafeTimer = b.barrierUp ? 9999 : this.strafeTimer;
    }
    let behind = 0;
    if (b.barrierUp) {
      let off = bearing - b.yaw;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      behind = Math.abs(off); // pi = directly behind
    }
    const prefer = b.hints?.prefer ?? (b.barrierUp ? 42 : 60);
    let circling = true;
    if (b.barrierUp && !onDrone) {
      // walk to a spot behind the hull, where the generators are
      const gx = b.x - Math.sin(b.yaw) * prefer;
      const gz = b.z - Math.cos(b.yaw) * prefer;
      const far = Math.hypot(gx - px, gz - pz);
      circling = far > 10;
      const yaw = g.scene.camYaw;
      const dx = (gx - px) / (far || 1);
      const dz = (gz - pz) / (far || 1);
      const fwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
      const rgt = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
      this.key('forward', circling && fwd > 0.35);
      this.key('back', circling && fwd < -0.35);
      this.key('right', circling && rgt > 0.35);
      this.key('left', circling && rgt < -0.35);
      this.key('boost', circling && far > 40 && P.boost > 45);
    } else {
      // the chase camera sits behind the suit facing the lock, so "forward" closes distance
      this.key('forward', dist > prefer + 6);
      this.key('back', dist < prefer - 8);
      this.key('right', this.strafe > 0);
      this.key('left', this.strafe < 0);
      this.key('boost', false);
    }

    // stuck against a ruin: hop over it
    this.stuckTimer += dt;
    if (this.stuckTimer >= 1) {
      const moved = Math.hypot(px - this.lastX, pz - this.lastZ);
      if (moved < 4 && (dist > prefer + 6 || circling)) {
        // back out, try the other way round, and jump it if there is boost to spare
        this.backTimer = 0.9;
        this.strafe = -this.strafe;
        if (P.boost > 30) this.hopTimer = 1.4;
      }
      this.lastX = px;
      this.lastZ = pz;
      this.stuckTimer = 0;
    }
    this.hopTimer -= dt;
    this.backTimer -= dt;
    if (this.backTimer > 0) {
      this.key('forward', false);
      this.key('back', true);
    }

    // ---- dodging ----
    let hover = this.hopTimer > 0;
    if (b.action === 'sweep') {
      let diff = b.sweepAngle - bearing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) < 0.2 && this.dashCooldown <= 0 && P.dashCharges >= 1 && Math.random() < this.skill + 0.25) {
        this.tap('dash');
        this.dashCooldown = 0.6;
      }
    }
    if (b.action === 'stompWarn' && b.actionTime > 0.5) hover = this.skill > 0.3;
    if (b.ringRadius >= 0 && b.ringRadius < dist + 6) hover = this.skill > 0.3;
    if (b.action === 'chargeWarn') {
      if (!this.deflectPlanned) {
        this.deflectPlanned = true;
        this.deflectRoll = Math.random();
      }
      const left = CONST.boss.typhon.charged.telegraph * g.difficulty.telegraph - b.actionTime;
      if (left < 0.13 && this.deflectRoll < this.skill) this.tap(this.slot('shield'));
    } else if (!b.hints) {
      this.deflectPlanned = false;
    }
    if (b.hints) {
      const h = b.hints;
      if (h.jump && this.skill > 0.3) hover = true;
      const dodge = () => {
        if (this.dashCooldown <= 0 && P.dashCharges >= 1 && Math.random() < this.skill + 0.25) {
          this.tap('dash');
          this.dashCooldown = 0.6;
        }
      };
      if (h.dash) dodge();
      if (h.deflectIn !== undefined) {
        if (!this.deflectPlanned) {
          this.deflectPlanned = true;
          this.deflectRoll = Math.random();
        }
        if (this.deflectRoll < this.skill * 0.7) {
          if (h.deflectIn < 0.13) this.tap(this.slot('shield'));
        } else if (h.deflectIn < 0.2) dodge();
      } else {
        this.deflectPlanned = false;
      }
    }
    if (this.dashCooldown <= 0.3) this.key('dash', hover);

    // ---- weapons ----
    const beamsWork = !b.barrierUp || onDrone;
    const cool = P.overheat <= 0 && P.venting <= 0;
    if (P.heat >= 76 && cool && P.megaCharge < 0) this.tap('vent');
    this.key('rifle', beamsWork && cool && P.heat < 70 && P.megaCharge < 0);
    const clearShot = (!b.barrierUp || behind > 1.45) && !onDrone;
    if (cool && P.heat < 56 && P.bazookaCooldown <= 0 && clearShot && P.megaCharge < 0) this.tap('bazooka');
    if (P.cooldowns.missiles <= 0 && clearShot && cool && P.megaCharge < 0) this.tap(this.slot('missiles'));
    if (P.cooldowns.drones <= 0 && P.dronesTime <= 0 && (!b.barrierUp || onDrone)) this.tap(this.slot('drones'));
    if (P.ult >= 100 && P.overload <= 0) this.tap(this.slot('overload'));
    // mega-beam: only when it can be held to full charge and will not overheat
    const megaKey = g.bindings.keys[this.slot('megabeam')];
    const calm = ['idle', 'knockdown', 'stagger', 'grounded', 'crash', 'surface', 'stunned', 'recover', 'burrow'].includes(b.action);
    if (!this.megaHold && !b.barrierUp && !onDrone && cool && P.cooldowns.megabeam <= 0 && (P.heat < 28 || P.overload > 0) && calm) {
      this.megaHold = true;
      g.input.inject(megaKey, false);
      g.input.inject(megaKey, true);
    } else if (this.megaHold && P.megaCharge < 0 && P.cooldowns.megabeam > 0) {
      this.megaHold = false;
      g.input.inject(megaKey, false);
    } else if (this.megaHold && P.megaCharge < 0 && P.cooldowns.megabeam <= 0 && !g.input.isDown(megaKey)) {
      this.megaHold = false;
    }
    if (dist < 20 && P.saber <= 0) this.tap('saber');
  }
}
