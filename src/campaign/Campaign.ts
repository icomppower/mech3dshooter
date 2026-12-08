// Campaign: four stages. Each one is a field of enemy outposts pouring out
// foot soldiers. Cut down an outpost's guard and its captain comes out; beat
// the captain to take the outpost. Take them all and the stage boss arrives.
// Soldiers drop repair kits, armor plates and weapon cores, and what you pick
// up stays with the suit for the rest of the campaign.
import * as THREE from 'three/webgpu';
import { hasComponent } from 'bitecs';
import { AIState, Enemy, EnemyKind, Health, Transform, type EnemyKindId } from '../components';
import { BOSSES } from '../boss';
import { CONST } from '../game/constants';
import { spawnEnemy } from '../game/spawn';
import { t } from '../i18n';
import { GruntKind, Horde, type GruntKindId } from './Horde';
import { Pickups, type PickupType } from './Pickups';
import type { Game } from '../game/types';

export interface Gear {
  armor: number;
  rifle: number;
  cannon: number;
  saber: number;
}

export interface Profile {
  /** Index of the next stage to play. */
  stage: number;
  gear: Gear;
  kills: number;
  time: number;
}

export interface StageDef {
  name: string;
  boss: string;
  outposts: number;
  /** Soldiers to cut down at an outpost before its captain comes out. */
  guard: number;
  /** Most soldiers on the field at once. */
  cap: number;
  /** Share of troopers / gunners / brutes. */
  mix: [number, number, number];
}

export const STAGES: StageDef[] = [
  { name: 'DUNE OUTSKIRTS', boss: 'leviathan', outposts: 2, guard: 130, cap: 60, mix: [0.8, 0.2, 0] },
  { name: 'BROKEN SKYLINE', boss: 'seraph', outposts: 3, guard: 130, cap: 72, mix: [0.62, 0.3, 0.08] },
  { name: 'BLACK SUN', boss: 'eclipse', outposts: 3, guard: 140, cap: 84, mix: [0.52, 0.32, 0.16] },
  { name: 'FORTRESS GATE', boss: 'typhon', outposts: 4, guard: 140, cap: 96, mix: [0.46, 0.32, 0.22] },
];

export const GEAR_MAX = 10;
/** Player damage against each stage's boss: early ones fall faster, late ones stand up to a geared suit. */
const BOSS_EDGE = [1.8, 1.4, 0.85, 0.9];
const CAPTAINS: EnemyKindId[] = [EnemyKind.Dom, EnemyKind.Zaku, EnemyKind.Gelgoog, EnemyKind.Char];

const KEY = 'gundam-arena.campaign';

export function newProfile(): Profile {
  return { stage: 0, gear: { armor: 0, rifle: 0, cannon: 0, saber: 0 }, kills: 0, time: 0 };
}

export function loadProfile(): Profile | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Profile | null;
    if (!raw || typeof raw.stage !== 'number' || raw.stage < 0 || raw.stage >= STAGES.length || !raw.gear) return null;
    return { ...newProfile(), ...raw, gear: { ...newProfile().gear, ...raw.gear } };
  } catch {
    return null;
  }
}

export function saveProfile(p: Profile | null): void {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    // private mode: the campaign just does not persist
  }
}

interface Outpost {
  x: number;
  z: number;
  kills: number;
  spawnTimer: number;
  captain: number; // eid, -1 = not out yet
  captured: boolean;
  group: THREE.Group;
  glow: THREE.MeshBasicMaterial[];
}

type Phase = 'outposts' | 'secured' | 'boss' | 'done';

const HOSTILE = new THREE.Color(4.2, 0.5, 0.3);
const TAKEN = new THREE.Color(0.4, 3.2, 2.6);

export class Campaign {
  readonly def: StageDef;
  readonly horde: Horde;
  readonly pickups: Pickups;
  readonly gear: Gear;
  phase: Phase = 'outposts';
  fury = 0;
  private outposts: Outpost[] = [];
  private timer = 0;
  private supplyTimer = 30;
  private milestone = 100;
  private baseDamage: number;
  private baseHp: number;
  private age = 0;

  constructor(private g: Game, readonly profile: Profile) {
    const stage = profile.stage;
    this.def = STAGES[stage];
    this.gear = { ...profile.gear };
    this.baseDamage = g.difficulty.playerDamage;
    this.baseHp = CONST.player.hp;
    this.horde = new Horde(g);
    this.horde.hpScale = 1 + stage * 0.3;
    this.horde.damageScale = 1 + stage * 0.3;
    this.horde.meleeTokens = 2 + stage;
    this.horde.rangedTokens = 2 + stage;
    this.horde.strikeGap = 0.6 / (1 + stage * 0.2);
    this.horde.shotGap = 0.8 / (1 + stage * 0.2);
    this.horde.onKill = (kind, x, y, z, home) => this.onGruntKilled(kind, x, y, z, home);
    // a repair kit is left lying until the suit actually needs it
    this.pickups = new Pickups(g, (type) => this.collect(type), (type) => (type !== 'repair' && type !== 'repairL') || Health.hp[g.player.eid] < Health.max[g.player.eid] - 1);
    g.horde = this.horde;
    this.applyGear(true);

    const n = this.def.outposts;
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + Math.PI / n + (i * 2 * Math.PI) / n;
      this.outposts.push(this.buildOutpost(Math.cos(a) * 80, Math.sin(a) * 80));
    }
    // a guard already standing at each outpost, and a welcome party near the player
    for (let i = 0; i < n; i++) for (let k = 0; k < 12; k++) this.spawnAt(i);
    const spawn = g.arena!.playerSpawn;
    for (let k = 0; k < 10; k++) {
      const a = Math.PI + (Math.random() - 0.5) * 1.6;
      const r = 26 + Math.random() * 14;
      this.horde.spawn(this.rollKind(), spawn.x + Math.sin(a) * r, spawn.z + Math.cos(a) * r, k % n);
    }
    g.hud.showBanner(t('STAGE {n}: {name}', { n: stage + 1, name: t(this.def.name) }), 3200);
  }

  // ---------- gear ----------

  /** Push gear levels into the numbers the combat code reads. */
  private applyGear(heal = false): void {
    const g = this.g;
    const G = this.gear;
    const U = g.upgrades;
    U.rifleDmg = 1 + G.rifle * 0.15;
    U.burst = G.rifle >= 4;
    U.bazookaDmg = 1 + G.cannon * 0.15;
    U.splash = 1 + G.cannon * 0.07;
    U.saberDmg = 1 + G.saber * 0.15;
    U.saberRange = 1 + G.saber * 0.06;
    U.armor = Math.pow(0.95, G.armor);
    U.power = this.fury > 0 ? 2 : 1;
    const e = g.player.eid;
    if (e < 0) return;
    const max = this.baseHp + G.armor * 25;
    const gained = max - Health.max[e];
    Health.max[e] = max;
    Health.hp[e] = heal ? max : Math.min(max, Health.hp[e] + Math.max(0, gained));
  }

  private collect(type: PickupType): void {
    const g = this.g;
    const G = this.gear;
    const e = g.player.eid;
    g.sfx.play('lock', 0.9);
    const heal = (frac: number) => {
      const amount = Math.min(Health.max[e] - Health.hp[e], Health.max[e] * frac);
      Health.hp[e] += amount;
      g.hud.feed(t('REPAIR KIT +{n}', { n: Math.round(amount) }), 'repair');
    };
    const level = (key: keyof Gear, label: string): void => {
      if (G[key] >= GEAR_MAX) {
        // nothing left to improve: it is worth a patch-up instead
        heal(0.12);
        return;
      }
      G[key] += 1;
      this.applyGear();
      g.hud.feed(t(label, { n: G[key] }), key);
      if (key === 'rifle' && G.rifle === 4) g.hud.feed(t('BURST FIRE UNLOCKED'), key);
    };
    switch (type) {
      case 'repair':
        heal(0.25);
        break;
      case 'repairL':
        heal(0.6);
        break;
      case 'armor':
        level('armor', 'ARMOR PLATE Lv {n}');
        break;
      case 'rifle':
        level('rifle', 'RIFLE CORE Lv {n}');
        break;
      case 'cannon':
        level('cannon', 'CANNON CORE Lv {n}');
        break;
      case 'saber':
        level('saber', 'SABER CORE Lv {n}');
        break;
      case 'energy':
        if (g.player.overload <= 0) g.player.ult = Math.min(100, g.player.ult + 35);
        g.hud.feed(t('ENERGY CELL'), 'energy');
        break;
      case 'fury':
        this.fury = 20;
        this.applyGear();
        g.hud.feed(t('FURY: DAMAGE x2'), 'fury');
        break;
    }
  }

  private randomCore(): PickupType {
    const pool: PickupType[] = ['rifle', 'cannon', 'saber'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private onGruntKilled(kind: GruntKindId, x: number, _y: number, z: number, home: number): void {
    const g = this.g;
    const post = this.outposts[home];
    if (post && !post.captured) post.kills += 1;
    // a suit in trouble finds more repair kits
    const e = g.player.eid;
    const hurt = Health.hp[e] / Health.max[e] < 0.4 ? 2.2 : 1;
    const r = Math.random();
    if (kind === GruntKind.Brute) {
      if (r < 0.3) this.pickups.drop('repair', x, z);
      else if (r < 0.37) this.pickups.drop(this.randomCore(), x, z);
      else if (r < 0.41) this.pickups.drop('armor', x, z);
      else if (r < 0.47) this.pickups.drop('fury', x, z);
    } else {
      const repair = 0.05 * hurt;
      if (r < repair) this.pickups.drop('repair', x, z);
      else if (r < repair + 0.006) this.pickups.drop(this.randomCore(), x, z);
      else if (r < repair + 0.01) this.pickups.drop('armor', x, z);
      else if (r < repair + 0.027) this.pickups.drop('energy', x, z);
      else if (r < repair + 0.031) this.pickups.drop('fury', x, z);
    }
    if (g.kills >= this.milestone) {
      g.hud.showBanner(t('{n} K.O.!', { n: this.milestone }), 1400);
      g.sfx.play('waveclear', 0.6);
      this.milestone += 100;
    }
  }

  // ---------- outposts ----------

  private buildOutpost(x: number, z: number): Outpost {
    const g = this.g;
    const y = g.arena!.groundHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.6, metalness: 0.6 });
    const glow: THREE.MeshBasicMaterial[] = [];
    const lit = (opacity = 1): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({ color: HOSTILE.clone(), transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: THREE.DoubleSide });
      if (opacity < 1) m.blending = THREE.AdditiveBlending;
      glow.push(m);
      return m;
    };
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 1.4, 8), steel);
    base.position.y = 0.5;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 16, 8), steel);
    mast.position.y = 9;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(5, 3), lit());
    flag.position.set(2.7, 15, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.22, 6, 40).rotateX(Math.PI / 2), lit());
    ring.position.y = 0.5;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 90, 8, 1, true), lit(0.28));
    beam.position.y = 62;
    for (const m of [base, mast]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    group.add(base, mast, flag, ring, beam);
    g.scene.scene.add(group);
    return { x, z, kills: 0, spawnTimer: 1 + Math.random(), captain: -1, captured: false, group, glow };
  }

  private rollKind(): GruntKindId {
    const m = this.def.mix;
    const r = Math.random();
    return r < m[0] ? GruntKind.Trooper : r < m[0] + m[1] ? GruntKind.Gunner : GruntKind.Brute;
  }

  private spawnAt(index: number): void {
    const post = this.outposts[index];
    const a = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * 11;
    this.horde.spawn(this.rollKind(), post.x + Math.cos(a) * r, post.z + Math.sin(a) * r, index);
  }

  private get capturedCount(): number {
    return this.outposts.filter((o) => o.captured).length;
  }

  /** Called for every ordinary enemy the player destroys: was it a captain? */
  onEnemyKilled(eid: number, pos: THREE.Vector3): void {
    const g = this.g;
    const post = this.outposts.find((o) => o.captain === eid && !o.captured);
    if (!post) return;
    post.captured = true;
    for (const m of post.glow) m.color.copy(TAKEN);
    this.pickups.drop('repairL', pos.x, pos.z);
    this.pickups.drop(this.randomCore(), pos.x + 2.5, pos.z + 1);
    if (Math.random() < 0.5) this.pickups.drop('armor', pos.x - 2.5, pos.z + 1);
    g.sfx.play('waveclear');
    g.hud.setBoss(null);
    const n = this.capturedCount;
    if (n < this.outposts.length) {
      g.hud.showBanner(t('OUTPOST TAKEN {a}/{b}', { a: n, b: this.outposts.length }), 2400);
    } else {
      this.phase = 'secured';
      this.timer = 5;
      this.horde.rout();
      g.hud.showBanner(t('AREA SECURED'), 2600);
    }
  }

  private captainOut(post: Outpost, index: number): void {
    const g = this.g;
    const stage = this.profile.stage;
    const kind = CAPTAINS[(index + stage) % CAPTAINS.length];
    const pos = new THREE.Vector3(post.x + 4, g.arena!.groundHeight(post.x + 4, post.z) + 2.4, post.z);
    const eid = spawnEnemy(g, kind, pos);
    const hp = 3200 + stage * 1300;
    Health.hp[eid] = hp;
    Health.max[eid] = hp;
    Enemy.state[eid] = AIState.Engage;
    g.meshes.get(eid)?.scale.setScalar(1.25);
    post.captain = eid;
    g.hud.showWarning(t('ENEMY CAPTAIN ON THE FIELD'), 2600);
    g.sfx.play('lock', 1);
  }

  // ---------- per frame ----------

  update(dt: number): void {
    const g = this.g;
    const e = g.player.eid;
    const px = Transform.x[e];
    const py = Transform.y[e];
    const pz = Transform.z[e];
    this.age += dt;

    if (this.fury > 0) {
      this.fury -= dt;
      if (this.fury <= 0) this.applyGear();
    }

    if (this.phase === 'outposts') {
      const open = this.outposts.filter((o) => !o.captured);
      this.outposts.forEach((post, i) => {
        if (post.captured) return;
        if (post.captain < 0 && post.kills >= this.def.guard) this.captainOut(post, i);
        post.spawnTimer -= dt;
        if (post.spawnTimer <= 0) {
          post.spawnTimer = 1.5 + Math.random();
          // fewer outposts left: each one sends more
          const squad = Math.min(this.def.cap - this.horde.alive, Math.round(8 / open.length) + 2);
          for (let k = 0; k < squad; k++) this.spawnAt(i);
        }
      });
      // the captain's health rides the boss bar
      const cap = open.find((o) => o.captain >= 0 && hasComponent(g.world, Enemy, o.captain));
      if (cap) g.hud.setBoss({ name: t('CAPTAIN'), hp: Health.hp[cap.captain] / Health.max[cap.captain], status: '', marks: [] });
    } else if (this.phase === 'secured') {
      this.timer -= dt;
      if (this.timer <= 0) this.bossArrives();
    } else if (this.phase === 'boss') {
      if (g.boss?.dead) {
        this.phase = 'done';
        g.difficulty.playerDamage = this.baseDamage;
      } else {
        this.supplyTimer -= dt;
        if (this.supplyTimer <= 0) {
          this.supplyTimer = 32;
          const a = Math.random() * Math.PI * 2;
          this.pickups.drop('repair', px + Math.cos(a) * 11, pz + Math.sin(a) * 11, py + 30);
          g.hud.feed(t('SUPPLY DROP'), 'repair');
        }
      }
    }

    for (const post of this.outposts) {
      post.group.children[3].rotation.y += dt * (post.captured ? 0.2 : 0.8);
      post.group.children[2].rotation.y = Math.sin(this.age * 2 + post.x) * 0.25;
    }
    this.horde.update(dt);
    this.pickups.update(dt, px, py, pz);
  }

  private bossArrives(): void {
    const g = this.g;
    const card = BOSSES.find((b) => b.id === this.def.boss);
    if (!card?.create) {
      this.phase = 'done';
      return;
    }
    this.phase = 'boss';
    g.difficulty.playerDamage = this.baseDamage * BOSS_EDGE[this.profile.stage];
    g.boss = card.create(g);
    g.hud.showWarning(t('WARNING: {name} APPROACHING', { name: g.boss.name }), 3200);
  }

  /** Where the player should head next: a captain, else the nearest standing outpost. */
  objective(): { x: number; z: number } | null {
    if (this.phase !== 'outposts') return null;
    const g = this.g;
    const e = g.player.eid;
    let best: { x: number; z: number } | null = null;
    let bestD = Infinity;
    for (const post of this.outposts) {
      if (post.captured) continue;
      const live = post.captain >= 0 && hasComponent(g.world, Enemy, post.captain);
      const x = live ? Transform.x[post.captain] : post.x;
      const z = live ? Transform.z[post.captain] : post.z;
      const d = Math.hypot(x - Transform.x[e], z - Transform.z[e]) - (live ? 1000 : 0);
      if (d < bestD) {
        bestD = d;
        best = { x, z };
      }
    }
    return best;
  }

  /** Living captain to fight, for the autopilot. */
  captain(): number {
    for (const post of this.outposts) {
      if (!post.captured && post.captain >= 0 && hasComponent(this.g.world, Enemy, post.captain)) return post.captain;
    }
    return -1;
  }

  hudLines(): { top: string; sub: string } {
    const top = t('STAGE {n}: {name}', { n: this.profile.stage + 1, name: t(this.def.name) });
    const sub =
      this.phase === 'outposts'
        ? t('OUTPOSTS {a}/{b}', { a: this.capturedCount, b: this.outposts.length })
        : this.phase === 'secured'
          ? t('AREA SECURED')
          : '';
    return { top, sub };
  }

  /** Stage won: bank the gear and move the campaign on. Returns true if that was the last stage. */
  finish(): boolean {
    const g = this.g;
    const p = this.profile;
    p.gear = { ...this.gear };
    p.kills += g.kills;
    p.time += g.elapsed;
    p.stage += 1;
    const last = p.stage >= STAGES.length;
    saveProfile(last ? null : p);
    return last;
  }

  debug(): Record<string, unknown> {
    return {
      stage: this.profile.stage,
      phase: this.phase,
      gear: { ...this.gear },
      fury: this.fury,
      outposts: this.outposts.map((o) => ({ x: o.x, z: o.z, kills: o.kills, captain: o.captain, captured: o.captured })),
      horde: this.horde.debug(),
      pickups: this.pickups.items.map((i) => ({ type: i.type, x: i.x, z: i.z })),
    };
  }

  /** Debug: drop a pickup at the player's feet. */
  give(type: PickupType): void {
    const e = this.g.player.eid;
    this.pickups.drop(type, Transform.x[e] + 3, Transform.z[e]);
  }

  /** Debug: jump straight to an outpost's captain, or to the boss. */
  skip(to: 'captain' | 'boss'): void {
    if (to === 'captain') {
      for (const post of this.outposts) if (!post.captured && post.captain < 0) post.kills = this.def.guard;
    } else if (this.phase === 'outposts') {
      for (const post of this.outposts) {
        post.captured = true;
        for (const m of post.glow) m.color.copy(TAKEN);
      }
      this.horde.rout();
      this.g.hud.setBoss(null);
      this.phase = 'secured';
      this.timer = 0.5;
    }
  }

  dispose(): void {
    this.horde.dispose();
    this.pickups.dispose();
    for (const post of this.outposts) post.group.parent?.remove(post.group);
    this.g.horde = null;
  }
}
