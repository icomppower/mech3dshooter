// Orchestrates the whole game: state machine (title -> hangar -> fight ->
// result), entity spawning, per-frame system scheduling, camera, HUD.
// Two modes share the arena: the boss fight, and Training (v1's five waves).
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity, createWorld, defineQuery } from 'bitecs';
import { Enemy, EnemyKind, Health, PlayerTag, Transform, Velocity, type EnemyKindId } from '../components';
import { CONST } from './constants';
import { ARENA_GRAVITY, buildDesertArena } from '../arena/DesertArena';
import { Quality, type QualityMode } from '../render/quality';
import { TouchControls } from '../ui/TouchControls';
import { applyStatic, onLangChange, t } from '../i18n';
import { Fx } from '../render/Fx';
import { BOSSES } from '../boss';
import { SuitRig } from '../player/SuitRig';
import { SUITS, applySuit, type SuitDef } from '../player/suits';
import type { SceneManager } from './SceneManager';
import { makeBody, spawnEnemy } from './spawn';
import { rollUpgrades } from './upgrades';
import { Input } from '../systems/input';
import { Bindings, SPECIALS, keyLabel } from '../systems/bindings';
import { HUD } from '../ui/HUD';
import { renderHangar, renderLangRows, renderLoadout, renderTitleControls, showResult } from '../ui/Menus';
import { SFX } from '../audio/sfx';
import { Music } from '../audio/music';
import { Vfx, renderSystem, spawnExplosion } from '../systems/render';
import { movementSystem } from '../systems/movement';
import { aimPoint, combatSystem, dealDamage } from '../systems/combat';
import { resetSpecials, specialCooldown, specialReady } from '../systems/specials';
import { aiSystem } from '../systems/ai';
import { physicsSystem } from '../systems/physics';
import { Bot } from '../debug/bot';
import { Campaign, STAGES, loadProfile, newProfile, saveProfile } from '../campaign/Campaign';
import type { PickupType } from '../campaign/Pickups';
import { formatTime } from '../ui/Menus';
import type { DifficultyId, Game, GameState, Mode, PlayerState, Upgrades } from './types';

const WAVES: EnemyKindId[][] = [
  [EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Zaku],
  [EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Dom],
  [EnemyKind.Zaku, EnemyKind.Dom, EnemyKind.Gelgoog, EnemyKind.Zaku],
  [EnemyKind.Gelgoog, EnemyKind.Gelgoog, EnemyKind.Gelgoog, EnemyKind.Dom],
  [EnemyKind.Char],
];

const enemyQuery = defineQuery([Enemy]);

function freshPlayerState(): PlayerState {
  return {
    eid: -1,
    heat: 0,
    overheat: 0,
    venting: 0,
    ventCooldown: 0,
    boost: CONST.player.boostMax,
    boostDelay: 0,
    dashCharges: CONST.player.dashCharges,
    dashTime: 0,
    dashX: 0,
    dashZ: 1,
    dashHeld: 0,
    thrusting: false,
    grounded: true,
    vy: 0,
    iframes: 0,
    fireCooldown: 0,
    bazookaCooldown: 0,
    burstShots: 0,
    burstTimer: 0,
    saber: 0,
    saberHit: true,
    saberCombo: 0,
    saberIdle: 99,
    megaCharge: -1,
    megaSlot: 0,
    cooldowns: { missiles: 0, drones: 0, megabeam: 0, shield: 0, overload: 0 },
    dronesTime: 0,
    shieldUp: 0,
    shieldPerfect: 0,
    ult: 0,
    overload: 0,
    lock: -1,
    shield: CONST.player.shield,
    shieldDelay: 0,
    afterimageTimer: 0,
    damageTaken: 0,
    damageDealt: 0,
  };
}

function freshUpgrades(): Upgrades {
  return { rifleDmg: 1, speed: 1, boostMax: 1, lockRange: 1, burst: false, bazookaDmg: 1, saberDmg: 1, saberRange: 1, splash: 1, power: 1, armor: 1 };
}

export class GameLoop {
  private g: Game;
  private lastTime = 0;
  private preview: SuitRig | null = null;
  private previewAngle = 0;
  private selectedBoss = 'typhon';
  private selectedSuit = localStorage.getItem('gundam-arena.suit') ?? 'kestrel';
  private suit: SuitDef = SUITS[0];
  private previewSuit = 'kestrel';
  private difficultyId: DifficultyId = 'normal';
  /** Where the loadout / pause screens return to. */
  private returnState: GameState = 'title';
  private endTimer = 0;
  private musicPhase = 0;
  // trailer mode (F9 free camera + no HUD, F10 slow motion)
  private trailer = false;
  private slowMo = false;
  private flyYaw = 0;
  private flyPitch = 0;
  // debug: autopilot and fast-forward
  private bot: Bot | null = null;
  private simSpeed = 1;
  // touch devices: on-screen controls, and the lock-on re-acquires by itself
  private touch: TouchControls | null = null;
  private autoLockTimer = 0;

  constructor(scene: SceneManager) {
    const quality = new Quality(Input.detectTouch());
    const bindings = new Bindings();
    this.g = {
      world: createWorld(),
      phys: new RAPIER.World({ x: 0, y: ARENA_GRAVITY, z: 0 }),
      scene,
      input: new Input(scene.renderer.domElement, bindings),
      bindings,
      hud: new HUD(),
      sfx: new SFX(),
      music: new Music(),
      vfx: new Vfx(),
      fx: new Fx(),
      meshes: new Map(),
      bodies: new Map(),
      player: freshPlayerState(),
      rig: null,
      upgrades: freshUpgrades(),
      taken: new Set(),
      state: 'title',
      mode: 'training',
      difficulty: { id: 'normal', ...CONST.boss.typhon.difficulty.normal },
      boss: null,
      horde: null,
      campaign: null,
      wave: 0,
      kills: 0,
      score: 0,
      elapsed: 0,
      clearTimer: 0,
      arena: null,
      quality,
    };
    scene.applyQuality(quality.tier);
    quality.onChange = (tier) => {
      scene.applyQuality(tier);
      this.g.arena?.applyQuality(tier);
      this.refreshQualityUi();
    };
    if (this.g.input.touch) {
      this.touch = new TouchControls(this.g.input, bindings, () => {
        if ((this.g.state === 'playing' || this.g.state === 'cleared') && !this.trailer) this.pause();
      });
      // the app going to the background must not leave the fight running
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && (this.g.state === 'playing' || this.g.state === 'cleared')) this.pause();
      });
    }
    applyStatic();
    renderLangRows();
    renderTitleControls(bindings, this.g.input.touch);
    onLangChange(() => this.refreshText());
    this.wireUi();
    this.setupPreview();
    this.refreshQualityUi();
    this.refreshSlots();
    if (location.hash.includes('debug')) this.installDebug();
  }

  // ---------- menus ----------

  private setupPreview(): void {
    const scene = this.g.scene.scene;
    scene.background = new THREE.Color(0x060a14);
    scene.add(new THREE.AmbientLight(0x334466, 2.2));
    const key = new THREE.DirectionalLight(0xffc089, 3.4);
    key.position.set(5, 8, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x4477cc, 2.2);
    rim.position.set(-5, 3, -6);
    scene.add(rim);
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 3.6, 0.2, 40),
      new THREE.MeshStandardMaterial({ color: 0x141c28, roughness: 0.7, metalness: 0.5 }),
    );
    pad.position.y = -1.9;
    scene.add(pad);
    this.previewSuit = this.selectedSuit;
    this.preview = new SuitRig((SUITS.find((d) => d.id === this.selectedSuit) ?? SUITS[0]).skin);
    scene.add(this.preview.root);
    const cam = this.g.scene.camera;
    cam.position.set(0, 1.2, 7);
    cam.lookAt(0, 0.2, 0);
  }

  /** Put the chosen suit on the turntable. */
  private dressPreview(): void {
    if (!this.preview || this.previewSuit === this.selectedSuit) return;
    const scene = this.preview.root.parent;
    if (!scene) return;
    scene.remove(this.preview.root);
    this.previewSuit = this.selectedSuit;
    this.preview = new SuitRig((SUITS.find((d) => d.id === this.selectedSuit) ?? SUITS[0]).skin);
    scene.add(this.preview.root);
  }

  private updatePreview(dt: number): void {
    if (!this.preview) return;
    this.previewAngle += dt * 0.45;
    this.preview.root.rotation.y = this.previewAngle;
    this.preview.update(dt, {
      speed: 0, forward: 0, right: 0, boosting: false, dashing: false, airborne: false, thrusting: false, vy: 0,
      saber: -1, saberCombo: 0, charge: -1, shield: false, aiming: false,
    });
    const cam = this.g.scene.camera;
    // look past the suit so it stands in the right third, clear of the menu
    cam.position.set(Math.sin(0.5) * 7.4, 1.2, Math.cos(0.5) * 7.4);
    cam.lookAt(-3.7, 0.1, 0.9);
  }

  /** Language changed, or keys were rebound: redraw every piece of generated text. */
  private refreshText(): void {
    const g = this.g;
    renderLangRows();
    renderTitleControls(g.bindings, g.input.touch);
    this.refreshQualityUi();
    this.refreshSlots();
    if (g.state === 'hangar') this.showHangar();
    if (g.state === 'loadout') renderLoadout(g.bindings, g.input, () => this.refreshSlots());
  }

  private refreshQualityUi(): void {
    const q = this.g.quality;
    this.g.hud.setQuality(this.touch ? q.shortText() : q.hudText(), q.mode, this.g.scene.isWebGPU);
  }

  private refreshSlots(): void {
    const b = this.g.bindings;
    this.g.hud.setLayout(
      CONST.player.dashCharges,
      b.slots.map((id, i) => ({ key: keyLabel(b.keys[b.slotAction(i)]), short: SPECIALS[id].short })),
    );
  }

  private showHangar(): void {
    const g = this.g;
    g.state = 'hangar';
    g.music.stop(0.8);
    g.sfx.stop('barrier');
    g.hud.setHudVisible(false);
    g.hud.clearTransient();
    g.input.releaseLock();
    this.dressPreview();
    renderHangar(this.selectedBoss, this.difficultyId, this.selectedSuit, (id) => {
      this.selectedBoss = id;
      this.showHangar();
    }, (id) => {
      this.selectedSuit = id;
      try {
        localStorage.setItem('gundam-arena.suit', id);
      } catch {
        // private mode: the choice just does not persist
      }
      this.showHangar();
    });
    const saved = loadProfile();
    document.getElementById('btn-campaign')!.textContent = saved && saved.stage > 0 ? t('CONTINUE CAMPAIGN · STAGE {n}', { n: saved.stage + 1 }) : t('CAMPAIGN');
    document.getElementById('btn-campaign-new')!.classList.toggle('hidden', !(saved && saved.stage > 0));
    g.hud.showScreen('hangar');
  }

  private openLoadout(): void {
    const g = this.g;
    this.returnState = g.state === 'playing' || g.state === 'cleared' ? 'paused' : g.state;
    g.state = 'loadout';
    g.music.setPaused(true);
    g.input.releaseLock();
    g.input.clear();
    renderLoadout(g.bindings, g.input, () => this.refreshSlots());
    g.hud.showScreen('loadout');
  }

  private closeLoadout(): void {
    const g = this.g;
    g.state = this.returnState;
    if (g.state === 'paused') g.hud.showScreen('pause');
    else if (g.state === 'hangar') this.showHangar();
    else g.hud.showScreen('title');
    renderTitleControls(g.bindings, g.input.touch); // keys may have been rebound
  }

  private wireUi(): void {
    const g = this.g;
    const on = (id: string, fn: () => void) => document.getElementById(id)!.addEventListener('click', fn);
    on('btn-start', () => {
      void g.sfx.init(); // first user gesture: safe to spin up audio
      this.showHangar();
    });
    document.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.difficultyId = btn.dataset.difficulty as DifficultyId;
        this.showHangar();
      });
    });
    on('btn-launch', () => {
      this.touch?.enterImmersive();
      this.startRun('boss');
    });
    on('btn-campaign', () => {
      this.touch?.enterImmersive();
      this.startRun('campaign');
    });
    on('btn-campaign-new', () => {
      saveProfile(null);
      this.touch?.enterImmersive();
      this.startRun('campaign');
    });
    on('btn-stage-next', () => this.startRun('campaign'));
    on('btn-stage-hangar', () => this.showHangar());
    on('btn-training', () => {
      this.touch?.enterImmersive();
      this.startRun('training');
    });
    on('btn-hangar-loadout', () => this.openLoadout());
    on('btn-title-controls', () => {
      void g.sfx.init();
      this.openLoadout();
    });
    on('btn-hangar-back', () => {
      g.state = 'title';
      g.hud.showScreen('title');
    });
    document.querySelectorAll<HTMLButtonElement>('.quality-btn[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        g.quality.setMode(btn.dataset.quality as QualityMode);
        this.refreshQualityUi();
      });
    });
    on('btn-resume', () => this.resume());
    on('btn-quit', () => this.showHangar());
    on('btn-pause-loadout', () => this.openLoadout());
    on('btn-loadout-close', () => this.closeLoadout());
    on('btn-loadout-reset', () => {
      g.bindings.reset();
      this.refreshSlots();
      renderLoadout(g.bindings, g.input, () => this.refreshSlots());
    });
    on('btn-result-hangar', () => this.showHangar());
    on('btn-result-retry', () => this.startRun('boss'));
    on('btn-again-lose', () => this.startRun(g.mode));
    on('btn-lose-hangar', () => this.showHangar());
    on('btn-again-win', () => this.startRun(g.mode === 'campaign' ? 'campaign' : 'training'));
    on('btn-win-hangar', () => this.showHangar());
    g.input.onLockLost = () => {
      if ((g.state === 'playing' || g.state === 'cleared') && !this.trailer) this.pause();
    };
    g.hud.showScreen('title');
  }

  // ---------- run setup ----------

  private startRun(mode: Mode): void {
    const g = this.g;
    const card = BOSSES.find((b) => b.id === this.selectedBoss);
    if (mode === 'boss' && !card?.create) mode = 'training';
    this.preview = null; // lived in the old scene; newScene() below replaces it
    g.boss?.dispose();
    g.boss = null;
    g.campaign?.dispose();
    g.campaign = null;
    g.horde = null;
    g.hud.setCampaign(null);
    resetSpecials(g);
    g.arena?.dispose();
    g.phys.free();
    g.world = createWorld();
    g.phys = new RAPIER.World({ x: 0, y: ARENA_GRAVITY, z: 0 });
    g.meshes.clear();
    g.bodies.clear();
    const scene = g.scene.newScene();
    g.vfx.attach(scene);
    g.fx.dispose();
    g.arena = buildDesertArena(scene, g.phys, g.scene.isWebGPU);
    g.fx = new Fx(g.scene, scene, g.arena);
    g.arena.applyQuality(g.quality.tier);
    g.scene.groundHeight = g.arena.groundHeight;
    g.quality.beginFight();
    this.suit = applySuit(this.selectedSuit);
    document.getElementById('pilot-name')!.textContent = this.suit.name;
    this.refreshSlots();
    g.player = freshPlayerState();
    g.upgrades = freshUpgrades();
    g.taken.clear();
    g.mode = mode;
    g.difficulty =
      mode !== 'training'
        ? { id: this.difficultyId, ...CONST.boss.typhon.difficulty[this.difficultyId] }
        : { id: 'hard', bossDamage: 1, playerDamage: 1, telegraph: 1 };
    g.wave = 0;
    g.kills = 0;
    g.score = 0;
    g.elapsed = 0;
    this.endTimer = 0;
    this.trailer = false;
    this.slowMo = false;
    g.scene.freeCamera = false;
    this.createPlayer();
    g.hud.clearTransient();
    g.hud.showScreen(null);
    g.hud.setHudVisible(true);
    g.hud.setBoss(null);
    g.state = 'playing';
    g.input.clear();
    g.input.requestLock();
    this.musicPhase = 1;
    g.music.start(1);
    if (mode === 'boss') {
      g.boss = card!.create!(g);
      g.hud.showWarning(t('WARNING: {name} APPROACHING', { name: g.boss.name }), 3200);
    } else if (mode === 'campaign') {
      // a fresh copy each time, so a retry starts the stage with the gear it began with
      g.campaign = new Campaign(g, loadProfile() ?? newProfile());
    } else {
      this.nextWave();
    }
  }

  private createPlayer(): void {
    const g = this.g;
    const spawn = g.arena!.playerSpawn;
    const eid = addEntity(g.world);
    addComponent(g.world, Transform, eid);
    addComponent(g.world, Velocity, eid);
    addComponent(g.world, Health, eid);
    addComponent(g.world, PlayerTag, eid);
    Transform.x[eid] = spawn.x;
    Transform.y[eid] = spawn.y;
    Transform.z[eid] = spawn.z;
    Transform.rotY[eid] = Math.PI; // face the arena centre, away from the camera
    Velocity.y[eid] = NaN;
    Health.hp[eid] = CONST.player.hp;
    Health.max[eid] = CONST.player.hp;
    g.rig = new SuitRig(this.suit.skin);
    g.scene.scene.add(g.rig.root);
    g.meshes.set(eid, g.rig.root);
    g.bodies.set(eid, makeBody(g, spawn.x, spawn.y, spawn.z, 1.0, 0.8));
    g.player.eid = eid;
    g.scene.snapCamera(spawn);
  }

  private nextWave(): void {
    const g = this.g;
    g.wave += 1;
    const comp = WAVES[g.wave - 1];
    const points = [...g.arena!.spawnPoints].sort(() => Math.random() - 0.5);
    comp.forEach((kind, i) => {
      const p = points[i % points.length];
      const x = p.x + (Math.random() - 0.5) * 4;
      const z = p.z + (Math.random() - 0.5) * 4;
      spawnEnemy(g, kind, new THREE.Vector3(x, g.arena!.groundHeight(x, z) + 2.2, z));
    });
    if (g.wave === 5) {
      g.hud.showWarning(t('WARNING: ACE DETECTED'));
      g.hud.showTaunt(t('Show me what that machine can do!'));
    } else {
      g.hud.showBanner(t('WAVE {n}', { n: g.wave }), 1600);
    }
  }

  // ---------- state transitions ----------

  private pause(): void {
    this.g.state = 'paused';
    this.g.music.setPaused(true);
    this.g.input.releaseLock();
    this.g.input.clear();
    this.g.hud.showScreen('pause');
  }

  private resume(): void {
    this.g.state = 'playing';
    this.g.music.setPaused(false);
    this.g.hud.showScreen(null);
    this.g.input.requestLock();
  }

  private showUpgradeScreen(after: 'wave' | 'victory'): void {
    const g = this.g;
    g.state = 'upgrade';
    g.input.releaseLock();
    const cards = rollUpgrades(g);
    g.hud.showUpgrades(
      cards.map((c) => ({ id: c.id, name: t(c.name), desc: t(c.desc) })),
      (id) => {
        const def = cards.find((c) => c.id === id)!;
        def.apply(g);
        g.taken.add(id);
        g.hud.showScreen(null);
        if (after === 'victory') {
          this.trainingVictory();
        } else {
          g.state = 'playing';
          g.input.requestLock();
          this.nextWave();
        }
      },
    );
  }

  private trainingVictory(): void {
    const g = this.g;
    g.music.stop(2);
    g.state = 'victory';
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    const timeBonus = Math.max(0, 3000 - Math.floor(g.elapsed) * 10);
    const total = g.kills * 100 + timeBonus;
    g.hud.setScoreText(t('SCORE: {total}  ({kills} kills x 100 + time bonus {bonus} — {time}s)', { total, kills: g.kills, bonus: timeBonus, time: Math.floor(g.elapsed) }));
    g.hud.showScreen('victory');
  }

  private bossVictory(): void {
    const g = this.g;
    g.state = 'result';
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    showResult({
      boss: this.selectedBoss,
      bossName: g.boss?.name ?? 'TARGET',
      difficulty: g.difficulty.id,
      time: g.elapsed,
      damageTaken: g.player.damageTaken,
      damageDealt: g.player.damageDealt,
    });
    g.hud.showScreen('result');
  }

  private stageClear(): void {
    const g = this.g;
    const c = g.campaign!;
    const stage = c.profile.stage;
    const last = c.finish();
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    const G = c.gear;
    const rows =
      `<span>${t('K.O.')}</span><span>${g.kills}</span>` +
      `<span>${t('TIME')}</span><span>${formatTime(g.elapsed)}</span>` +
      `<span>${t('DAMAGE TAKEN')}</span><span>${Math.round(g.player.damageTaken)}</span>` +
      `<span>${t('ARMOR')}</span><span>Lv ${G.armor}</span>` +
      `<span>${t('RIFLE')}</span><span>Lv ${G.rifle}</span>` +
      `<span>${t('CANNON')}</span><span>Lv ${G.cannon}</span>` +
      `<span>${t('SABER')}</span><span>Lv ${G.saber}</span>`;
    if (last) {
      g.state = 'victory';
      g.hud.setScoreText(t('CAMPAIGN COMPLETE — {kills} K.O. in {time}', { kills: c.profile.kills, time: formatTime(c.profile.time) }));
      g.hud.showScreen('victory');
    } else {
      g.state = 'stage';
      document.getElementById('stage-title')!.textContent = t('STAGE {n} CLEARED', { n: stage + 1 });
      document.getElementById('stage-stats')!.innerHTML = rows;
      document.getElementById('stage-next')!.textContent = t('NEXT: STAGE {n} — {name}', { n: stage + 2, name: t(STAGES[stage + 1].name) });
      g.hud.showScreen('stage');
    }
  }

  private gameOver(): void {
    const g = this.g;
    g.music.stop(2.5);
    g.sfx.stop('barrier');
    g.state = 'gameover';
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    g.hud.setGameOverText(
      g.boss
        ? t('{name} at {pct}% — phase {phase}', { name: g.boss.name, pct: Math.ceil((g.boss.hp / g.boss.hpMax) * 100), phase: g.boss.phase })
        : g.campaign
          ? t('Stage {n} — {kills} K.O.', { n: g.campaign.profile.stage + 1, kills: g.kills })
          : t('Wave {wave} — {kills} enemies destroyed', { wave: g.wave, kills: g.kills }),
    );
    g.hud.showScreen('gameover');
  }

  // ---------- main loop ----------

  start(): void {
    this.lastTime = performance.now();
    const frame = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.update(Math.min(0.05, rawDt), rawDt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private stepSim(dt: number): void {
    const g = this.g;
    g.elapsed += dt;
    movementSystem(g, dt);
    aiSystem(g, dt);
    g.boss?.update(dt);
    physicsSystem(g, dt);
    g.campaign?.update(dt);
    combatSystem(g, dt);

    // player death
    if (Health.hp[g.player.eid] <= 0) {
      const e = g.player.eid;
      spawnExplosion(g, new THREE.Vector3(Transform.x[e], Transform.y[e] + 1, Transform.z[e]), 2.5);
      g.sfx.play('explosion');
      this.gameOver();
      return;
    }

    if (g.mode !== 'training') {
      // the theme follows the phase, and dies with the boss
      if (g.boss && !g.boss.dead && g.boss.phase !== this.musicPhase) {
        this.musicPhase = g.boss.phase;
        g.music.setPhase(g.boss.phase);
      }
      if (g.boss?.dead && g.music.active) g.music.stop(3);
      // boss down: let the wreck burn for a moment, then the result screen
      if (g.boss?.dead) {
        this.endTimer += dt;
        if (this.endTimer > 4.5) {
          if (g.campaign) this.stageClear();
          else this.bossVictory();
        }
      }
      return;
    }

    // training: wave clear -> 3 s pause -> next wave / upgrades / victory
    if (g.state === 'playing' && enemyQuery(g.world).length === 0) {
      g.state = 'cleared';
      g.clearTimer = 3;
      g.hud.showBanner(t('WAVE CLEARED'), 2600);
      g.sfx.play('waveclear');
    } else if (g.state === 'cleared') {
      g.clearTimer -= dt;
      if (g.clearTimer <= 0) {
        if (g.wave === 5) this.showUpgradeScreen('victory');
        else if (g.wave === 2 || g.wave === 4) this.showUpgradeScreen('wave');
        else {
          g.state = 'playing';
          this.nextWave();
        }
      }
    }
  }

  private updateTrailer(dt: number): void {
    const g = this.g;
    const cam = g.scene.camera;
    const { dx, dy } = g.input.consumeMouseDelta();
    this.flyYaw -= dx * 0.0026;
    this.flyPitch = THREE.MathUtils.clamp(this.flyPitch - dy * 0.0026, -1.5, 1.5);
    cam.rotation.set(this.flyPitch, this.flyYaw, 0, 'YXZ');
    const speed = (g.input.isDown('ShiftLeft') ? 70 : 22) * dt;
    const fwd = new THREE.Vector3(0, 0, -1).applyEuler(cam.rotation);
    const right = new THREE.Vector3(1, 0, 0).applyEuler(cam.rotation);
    const move = (code: string) => (g.input.isDown(code) ? 1 : 0);
    cam.position.addScaledVector(fwd, (move('KeyW') - move('KeyS')) * speed);
    cam.position.addScaledVector(right, (move('KeyD') - move('KeyA')) * speed);
    cam.position.y += (move('Space') - move('KeyC')) * speed;
  }

  private toggleTrailer(): void {
    const g = this.g;
    this.trailer = !this.trailer;
    g.scene.freeCamera = this.trailer;
    g.input.suppressed = this.trailer;
    g.hud.setHudVisible(!this.trailer);
    document.body.classList.toggle('trailer', this.trailer);
    if (this.trailer) {
      const e = new THREE.Euler().setFromQuaternion(g.scene.camera.quaternion, 'YXZ');
      this.flyYaw = e.y;
      this.flyPitch = e.x;
      g.input.requestLock();
    }
  }

  private update(frameDt: number, rawDt: number): void {
    const g = this.g;
    const inCombat = g.state === 'playing' || g.state === 'cleared';

    if (this.touch) {
      this.touch.setActive(inCombat && !this.trailer);
      // no spare finger for a lock key: pick up a target whenever there is none
      this.autoLockTimer -= frameDt;
      if (inCombat && g.player.lock < 0 && this.autoLockTimer <= 0) {
        this.autoLockTimer = 0.7;
        g.input.inject(g.bindings.keys.lock, true);
        g.input.inject(g.bindings.keys.lock, false);
      }
    }

    if (inCombat) {
      if (g.input.wasPressed('F9')) this.toggleTrailer();
      if (g.input.wasPressed('F10')) this.slowMo = !this.slowMo;
    }
    const dt = frameDt * (this.slowMo && inCombat ? 0.2 : 1);

    if (inCombat) {
      // re-acquire pointer lock if the user clicked back in
      if (!g.input.locked && g.input.wasPressed('Mouse0')) g.input.requestLock();
      if (g.input.pressed('loadout') && !this.trailer) {
        this.openLoadout();
      } else if (g.fx.hitStopFrames > 0) {
        g.fx.hitStopFrames -= 1; // frozen frame: sells the saber hit
      } else {
        // debug fast-forward runs several fixed steps per frame
        const steps = this.simSpeed > 1 ? this.simSpeed : 1;
        for (let i = 0; i < steps && (g.state === 'playing' || g.state === 'cleared'); i++) {
          this.bot?.update(this.simSpeed > 1 ? 1 / 60 : dt);
          this.stepSim(this.simSpeed > 1 ? 1 / 60 : dt);
          if (i < steps - 1) g.input.endFrame();
        }
      }
    }
    g.fx.update(frameDt, inCombat ? dt : 0);
    g.scene.postfx.setShimmer(g.fx.heat);

    // preview orbits the suit on the title / hangar / loadout screens
    if (!g.arena) this.updatePreview(frameDt);

    // camera follows the player whenever a run exists
    if (g.arena && g.player.eid >= 0) {
      const eid = g.player.eid;
      const playerPos = new THREE.Vector3(Transform.x[eid], Transform.y[eid], Transform.z[eid]);
      const lockPos = g.player.lock >= 0 ? aimPoint(g.player.lock) : null;
      const live = g.state === 'playing' || g.state === 'cleared';
      if (this.trailer) {
        this.updateTrailer(frameDt);
      } else {
        const { dx, dy } = g.input.consumeMouseDelta();
        const useDelta = live && g.input.locked;
        g.scene.shake = g.fx.trauma;
        g.scene.updateCamera(playerPos, lockPos, useDelta ? dx : 0, useDelta ? dy : 0, frameDt, g.boss && !g.boss.dead ? 1.35 : 1);
      }
      g.arena.update(live ? dt : 0, g.scene.camera, playerPos);
      renderSystem(g, live ? dt : 0);
      this.updateHud(lockPos);
      if (live && !g.quality.settled) {
        g.quality.sample(rawDt);
        if (g.quality.settled) this.refreshQualityUi();
      }
    }

    g.scene.render(frameDt);
    g.input.endFrame();
  }

  private updateHud(lockPos: THREE.Vector3 | null): void {
    const g = this.g;
    const P = g.player;
    let status = '';
    if (P.venting > 0) status = t('VENTING');
    else if (P.overheat > 0) status = t('WEAPONS LOCKED');
    else if (P.megaCharge >= 0) status = t('CHARGING {pct}%', { pct: Math.round((P.megaCharge / CONST.specials.megabeam.charge) * 100) });
    else if (P.overload > 0) status = t('OVERLOAD {t}', { t: P.overload.toFixed(1) });
    else if (P.shieldUp > 0) status = P.shieldPerfect > 0 ? t('DEFLECT') : t('GUARD');
    g.hud.update({
      hp: Health.hp[P.eid],
      hpMax: Health.max[P.eid],
      shield: P.shield,
      shieldMax: CONST.player.shield,
      heat: P.heat,
      boost: P.boost,
      boostMax: CONST.player.boostMax * g.upgrades.boostMax,
      dash: P.dashCharges,
      overheat: P.overheat > 0,
      status,
      slots: g.bindings.slots.map((id) => ({
        cooldown: specialCooldown(g, id),
        ready: specialReady(g, id),
        active:
          (id === 'drones' && P.dronesTime > 0) ||
          (id === 'overload' && P.overload > 0) ||
          (id === 'megabeam' && P.megaCharge >= 0) ||
          (id === 'shield' && P.shieldUp > 0),
        meter: id === 'overload' ? P.ult / 100 : 0,
      })),
      topLine: g.campaign ? g.campaign.hudLines().top : g.mode === 'training' ? t('WAVE {a}/{b}', { a: Math.max(1, g.wave), b: 5 }) : '',
      subLine: g.campaign ? g.campaign.hudLines().sub : g.mode === 'training' ? t('ENEMIES: {n}', { n: enemyQuery(g.world).length }) : '',
    });
    if (g.campaign) {
      const goal = g.campaign.objective();
      let arrow: { angle: number; dist: number } | null = null;
      if (goal) {
        const dx = goal.x - Transform.x[P.eid];
        const dz = goal.z - Transform.z[P.eid];
        const yaw = g.scene.camYaw;
        // bearing relative to where the camera looks: 0 = straight ahead
        arrow = { angle: Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw)), dist: Math.hypot(dx, dz) };
      }
      g.hud.setCampaign({ ko: g.kills, gear: g.campaign.gear, fury: g.campaign.fury, arrow });
    }
    if (lockPos) {
      const s = g.scene.worldToScreen(lockPos);
      g.hud.setReticle(s.x, s.y, !s.behind, g.boss ? g.boss.label(P.lock) : '');
    } else {
      g.hud.setReticle(0, 0, false);
    }
    g.hud.setAimState(g.input.locked, P.lock >= 0);
  }

  // ---------- debug ----------

  /** `#debug`: numeric state and controls for automated checks (window.__dbg). */
  private installDebug(): void {
    const g = this.g;
    let fps = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frames++;
      if (now - last >= 1000) {
        fps = (frames * 1000) / (now - last);
        frames = 0;
        last = now;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as unknown as Record<string, unknown>).__dbg = {
      game: g,
      comp: Transform,
      state: () => {
        const info = g.scene.renderer.info;
        const eid = g.player.eid;
        const P = g.player;
        return {
          state: g.state,
          mode: g.mode,
          touch: this.touch ? { ...this.touch.stick } : null,
          camYaw: g.scene.camYaw,
          music: g.music.debug(),
          difficulty: g.difficulty,
          elapsed: g.elapsed,
          backend: g.scene.isWebGPU ? 'webgpu' : 'webgl2',
          tier: g.quality.tier.name,
          qualityMode: g.quality.mode,
          settled: g.quality.settled,
          sampledFps: g.quality.lastFps,
          fps,
          pixelRatio: g.scene.pixelRatio,
          drawCalls: info.render.drawCalls,
          triangles: info.render.triangles,
          arena: g.arena ? g.arena.stats() : null,
          fx: g.fx.stats(),
          hitStop: g.fx.hitStopFrames,
          player:
            eid >= 0
              ? {
                  x: Transform.x[eid], y: Transform.y[eid], z: Transform.z[eid], rot: Transform.rotY[eid],
                  hp: Health.hp[eid], shield: P.shield, heat: P.heat, boost: P.boost, dash: P.dashCharges,
                  grounded: P.grounded, thrusting: P.thrusting, iframes: P.iframes, ult: P.ult, overload: P.overload,
                  lock: P.lock, saberCombo: P.saberCombo, megaCharge: P.megaCharge, shieldUp: P.shieldUp,
                  drones: P.dronesTime, cooldowns: { ...P.cooldowns }, damageTaken: P.damageTaken, damageDealt: P.damageDealt,
                }
              : null,
          groundAtPlayer: g.arena && eid >= 0 ? g.arena.groundHeight(Transform.x[eid], Transform.z[eid]) : null,
          enemies: enemyQuery(g.world).length,
          enemyHp: [...enemyQuery(g.world)].map((e) => Health.hp[e]),
          boss: g.boss ? g.boss.debug() : null,
          kills: g.kills,
          hpMax: eid >= 0 ? Health.max[eid] : 0,
          upgrades: { ...g.upgrades },
          campaign: g.campaign ? g.campaign.debug() : null,
          slots: [...g.bindings.slots],
        };
      },
      /** Ray-cast the physics heightfield and compare with the height function. */
      groundError: (samples = 200) => {
        if (!g.arena) return null;
        let worst = 0;
        for (let i = 0; i < samples; i++) {
          const x = (Math.random() * 2 - 1) * 190;
          const z = (Math.random() * 2 - 1) * 190;
          const ray = new RAPIER.Ray({ x, y: 200, z }, { x: 0, y: -1, z: 0 });
          const hit = g.phys.castRay(ray, 400, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
          if (!hit) return Infinity;
          const y = 200 - hit.timeOfImpact;
          // ruins sit above the ground, so only a surface *below* it is an error
          worst = Math.max(worst, g.arena.groundHeight(x, z) - y);
        }
        return worst;
      },
      setQuality: (mode: QualityMode) => g.quality.setMode(mode),
      blast: (x: number, z: number, strength = 1.5) => {
        if (!g.arena) return;
        spawnExplosion(g, new THREE.Vector3(x, g.arena.groundHeight(x, z) + 1, z), strength);
      },
      /** Park the camera for inspection; call with no arguments to release. */
      cam: (px?: number, py?: number, pz?: number, tx = 0, ty = 0, tz = 0) => {
        g.scene.freeCamera = px !== undefined;
        if (px !== undefined) {
          g.scene.camera.position.set(px, py ?? 10, pz ?? 0);
          g.scene.camera.lookAt(tx, ty, tz);
        }
      },
      setEnemyHp: (hp: number) => {
        for (const e of enemyQuery(g.world)) {
          Health.hp[e] = hp;
          Health.max[e] = hp;
        }
      },
      /** Put the player `dist` in front of the nearest enemy, facing it. */
      nearEnemy: (dist: number) => {
        const list = [...enemyQuery(g.world)];
        if (list.length === 0) return -1;
        const e = list[0];
        const x = Transform.x[e];
        const z = Transform.z[e] + dist;
        const p = g.player.eid;
        const y = Transform.y[e];
        g.bodies.get(p)?.setTranslation({ x, y, z }, true);
        Transform.x[p] = x;
        Transform.y[p] = y;
        Transform.z[p] = z;
        Transform.rotY[p] = Math.PI;
        g.scene.camYaw = 0;
        g.player.lock = e;
        return e;
      },
      killEnemies: () => {
        for (const e of enemyQuery(g.world)) Health.hp[e] = 0;
      },
      /** Move the player (and its physics body). */
      teleport: (x: number, z: number, y?: number) => {
        const e = g.player.eid;
        const ty = y ?? (g.arena ? g.arena.groundHeight(x, z) + 2 : 2);
        g.bodies.get(e)?.setTranslation({ x, y: ty, z }, true);
        g.bodies.get(e)?.setLinvel({ x: 0, y: 0, z: 0 }, true);
        Transform.x[e] = x;
        Transform.y[e] = ty;
        Transform.z[e] = z;
      },
      set: (patch: Partial<PlayerState>) => Object.assign(g.player, patch),
      setHp: (hp: number) => {
        Health.hp[g.player.eid] = hp;
      },
      /** Damage destructible cover within `radius` of a point. */
      wreck: (x: number, z: number, radius: number, dmg = 99999) => {
        if (!g.arena) return;
        g.arena.damageRuins(new THREE.Vector3(x, g.arena.groundHeight(x, z) + 2, z), radius, dmg);
      },
      impact: (x: number, z: number, kind: 'beam' | 'blast' | 'megabeam' | 'stomp', size = 1) => {
        if (g.arena) g.fx.impact(new THREE.Vector3(x, g.arena.groundHeight(x, z), z), kind, size);
      },
      flash: (v: number) => g.fx.flash(v, 0.6),
      /** Player damage straight onto a boss part, e.g. hitPart('knee', 0, 500, 1). */
      hitPart: (kind: string, index: number, dmg: number, dtype = 1) => {
        const parts = (g.boss?.debug().parts ?? []) as { eid: number; kind: string; index: number }[];
        const part = parts.find((p) => p.kind === kind && p.index === index);
        return part ? dealDamage(g, part.eid, dmg, dtype as 0 | 1 | 2, aimPoint(part.eid)) : -1;
      },
      /** Set boss HP as a fraction (to jump to a phase). */
      bossHp: (frac: number) => {
        if (g.boss) (g.boss as unknown as { hp: number }).hp = g.boss.hpMax * frac;
      },
      /** Autopilot (balance oracle). `skill` 0..1 scales its dodging. */
      bot: (on: boolean, skill = 0.7) => {
        this.bot = on ? new Bot(g, skill) : null;
        g.input.forceLocked = on;
        if (!on) g.input.clear();
      },
      /** Fast-forward: N fixed 1/60 s steps per rendered frame. */
      speed: (n: number) => {
        this.simSpeed = Math.max(1, Math.floor(n));
      },
      /** Campaign helpers: wipe the save, set the stage to start from, hand out pickups, skip ahead. */
      campaignReset: (stage = 0) => {
        const p = newProfile();
        p.stage = stage;
        saveProfile(stage > 0 ? p : null);
      },
      give: (type: PickupType) => g.campaign?.give(type),
      skip: (to: 'captain' | 'boss') => g.campaign?.skip(to),
      nextStage: () => {
        if (g.state === 'stage') this.startRun('campaign');
      },
      start: (mode: Mode, difficulty?: DifficultyId, boss?: string, suit?: string) => {
        if (difficulty) this.difficultyId = difficulty;
        if (boss) this.selectedBoss = boss;
        if (suit) this.selectedSuit = suit;
        void g.sfx.init();
        this.startRun(mode);
      },
    };
  }
}
