// Orchestrates the whole run: game-state machine (title ->
// waves -> upgrades -> victory/defeat), entity spawning, per-frame system
// scheduling, camera, HUD.
import * as THREE from 'three/webgpu';
import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity, createWorld, defineQuery } from 'bitecs';
import {
  AIState,
  Enemy,
  EnemyKind,
  Health,
  PlayerTag,
  Transform,
  Velocity,
  type EnemyKindId,
} from '../components';
import { CONST, enemyStats } from './constants';
import { ARENA_GRAVITY, buildDesertArena } from '../arena/DesertArena';
import { Quality, type QualityMode } from '../render/quality';
import type { SceneManager } from './SceneManager';
import { createEnemyMesh, createGundam } from './MeshFactory';
import { rollUpgrades } from './upgrades';
import { Input } from '../systems/input';
import { HUD } from '../ui/HUD';
import { SFX } from '../audio/sfx';
import { Vfx, renderSystem, spawnExplosion } from '../systems/render';
import { movementSystem } from '../systems/movement';
import { combatSystem } from '../systems/combat';
import { aiSystem } from '../systems/ai';
import { physicsSystem } from '../systems/physics';
import type { Game, PlayerState, Upgrades } from './types';

const WAVES: EnemyKindId[][] = [
  [EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Zaku],
  [EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Zaku, EnemyKind.Dom],
  [EnemyKind.Zaku, EnemyKind.Dom, EnemyKind.Gelgoog, EnemyKind.Zaku],
  [EnemyKind.Gelgoog, EnemyKind.Gelgoog, EnemyKind.Gelgoog, EnemyKind.Dom],
  [EnemyKind.Char],
];

const enemyQuery = defineQuery([Enemy]);

function castShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

function freshPlayerState(): PlayerState {
  return {
    eid: -1,
    heat: 0,
    overheat: 0,
    venting: 0,
    ventCooldown: 0,
    boost: CONST.player.boostMax,
    dashTime: 0,
    dashX: 0,
    dashZ: 1,
    iframes: 0,
    weapon: 'rifle',
    fireCooldown: 0,
    charge: -1,
    burstShots: 0,
    burstTimer: 0,
    saber: 0,
    saberHit: true,
    lock: -1,
    shield: CONST.player.shield,
    shieldDelay: 0,
    afterimageTimer: 0,
  };
}

function freshUpgrades(): Upgrades {
  return { rifleDmg: 1, speed: 1, boostMax: 1, lockRange: 1, burst: false };
}

export class GameLoop {
  private g: Game;
  private lastTime = 0;
  private previewMesh: THREE.Group | null = null;
  private previewAngle = 0;

  constructor(scene: SceneManager) {
    const quality = new Quality();
    this.g = {
      world: createWorld(),
      phys: new RAPIER.World({ x: 0, y: ARENA_GRAVITY, z: 0 }),
      scene,
      input: new Input(scene.renderer.domElement),
      hud: new HUD(),
      sfx: new SFX(),
      vfx: new Vfx(),
      meshes: new Map(),
      bodies: new Map(),
      player: freshPlayerState(),
      upgrades: freshUpgrades(),
      taken: new Set(),
      state: 'title',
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
    this.wireUi();
    this.setupPreview();
    this.refreshQualityUi();
    if (location.hash.includes('debug')) this.installDebug();
  }

  private refreshQualityUi(): void {
    const q = this.g.quality;
    this.g.hud.setQuality(q.hudText(), q.mode, this.g.scene.isWebGPU);
  }

  /** `#debug`: numeric state for automated checks (window.__dbg). */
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
      state: () => {
        const info = g.scene.renderer.info;
        const eid = g.player.eid;
        return {
          state: g.state,
          backend: g.scene.isWebGPU ? 'webgpu' : 'webgl2',
          tier: g.quality.tier.name,
          mode: g.quality.mode,
          settled: g.quality.settled,
          sampledFps: g.quality.lastFps,
          fps,
          pixelRatio: g.scene.pixelRatio,
          drawCalls: info.render.drawCalls,
          triangles: info.render.triangles,
          arena: g.arena ? g.arena.stats() : null,
          player: eid >= 0 ? { x: Transform.x[eid], y: Transform.y[eid], z: Transform.z[eid] } : null,
          groundAtPlayer: g.arena && eid >= 0 ? g.arena.groundHeight(Transform.x[eid], Transform.z[eid]) : null,
          enemies: enemyQuery(g.world).length,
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
          const hit = g.phys.castRay(ray, 400, true);
          if (!hit) return Infinity;
          // ruins sit above the ground, so only count hits at or below it
          const y = 200 - hit.timeOfImpact;
          const err = g.arena.groundHeight(x, z) - y;
          if (err > worst) worst = err;
          if (y < g.arena.groundHeight(x, z) - 0.5) worst = Math.max(worst, 99);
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
      killEnemies: () => {
        for (const e of enemyQuery(g.world)) Health.hp[e] = 0;
      },
    };
  }

  private setupPreview(): void {
    const scene = this.g.scene.scene;
    scene.background = new THREE.Color(0x060a14);
    scene.add(new THREE.AmbientLight(0x223355, 1.8));
    const key = new THREE.DirectionalLight(0x88bbff, 3.2);
    key.position.set(5, 10, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x3366bb, 1.4);
    rim.position.set(-5, 2, -5);
    scene.add(rim);
    const ground = new THREE.Mesh(
      new THREE.CylinderGeometry(4, 4, 0.1, 32),
      new THREE.MeshStandardMaterial({ color: 0x0a1828, roughness: 0.9, metalness: 0.3 }),
    );
    ground.position.y = -0.55;
    scene.add(ground);
    this.previewMesh = createGundam();
    scene.add(this.previewMesh);
    // Point camera at Gundam immediately
    const cam = this.g.scene.camera;
    cam.position.set(0, 3.5, 7);
    cam.lookAt(0, 1.5, 0);
  }

  private updatePreview(dt: number): void {
    if (!this.previewMesh) return;
    this.previewAngle += dt * 0.5;
    this.previewMesh.rotation.y = this.previewAngle;
    const cam = this.g.scene.camera;
    const r = 6.5;
    cam.position.set(Math.sin(this.previewAngle * 0.22) * r, 3.5, Math.cos(this.previewAngle * 0.22) * r);
    cam.lookAt(0, 1.5, 0);
  }

  private wireUi(): void {
    const g = this.g;
    const byId = (id: string) => document.getElementById(id)!;
    byId('btn-start').addEventListener('click', () => {
      void g.sfx.init(); // first user gesture: safe to spin up audio
      this.startGame();
    });
    document.querySelectorAll<HTMLButtonElement>('.quality-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        g.quality.setMode(btn.dataset.quality as QualityMode);
        this.refreshQualityUi();
      });
    });
    byId('btn-resume').addEventListener('click', () => this.resume());
    byId('btn-quit').addEventListener('click', () => this.quitToTitle());
    byId('btn-again-lose').addEventListener('click', () => this.startGame());
    byId('btn-again-win').addEventListener('click', () => this.startGame());
    g.input.onLockLost = () => {
      if (g.state === 'playing' || g.state === 'cleared') this.pause();
    };
    g.hud.showScreen('title');
  }

  // ---------- run setup ----------

  private startGame(): void {
    const g = this.g;
    this.previewMesh = null; // mesh lived in old scene; newScene() below replaces it
    g.arena?.dispose();
    g.phys.free();
    g.world = createWorld();
    g.phys = new RAPIER.World({ x: 0, y: ARENA_GRAVITY, z: 0 });
    g.meshes.clear();
    g.bodies.clear();
    const scene = g.scene.newScene();
    g.vfx.attach(scene);
    g.arena = buildDesertArena(scene, g.phys);
    g.arena.applyQuality(g.quality.tier);
    g.scene.groundHeight = g.arena.groundHeight;
    g.quality.beginFight();
    g.player = freshPlayerState();
    g.upgrades = freshUpgrades();
    g.taken.clear();
    g.wave = 0;
    g.kills = 0;
    g.score = 0;
    g.elapsed = 0;
    this.createPlayer();
    g.hud.showScreen(null);
    g.hud.setHudVisible(true);
    g.state = 'playing';
    g.input.requestLock();
    this.nextWave();
  }

  private makeBody(x: number, y: number, z: number, halfH: number, r: number): RAPIER.RigidBody {
    const body = this.g.phys.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).lockRotations().setLinearDamping(0.3),
    );
    this.g.phys.createCollider(RAPIER.ColliderDesc.capsule(halfH, r), body);
    return body;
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
    Health.hp[eid] = CONST.player.hp;
    Health.max[eid] = CONST.player.hp;
    const mesh = createGundam();
    castShadows(mesh);
    g.scene.scene.add(mesh);
    g.meshes.set(eid, mesh);
    g.bodies.set(eid, this.makeBody(spawn.x, spawn.y, spawn.z, 1.0, 0.8));
    g.player.eid = eid;
    g.scene.snapCamera(spawn);
  }

  private spawnEnemy(kind: EnemyKindId, pos: THREE.Vector3): void {
    const g = this.g;
    const s = enemyStats(kind);
    const eid = addEntity(g.world);
    addComponent(g.world, Transform, eid);
    addComponent(g.world, Velocity, eid);
    addComponent(g.world, Health, eid);
    addComponent(g.world, Enemy, eid);
    Transform.x[eid] = pos.x;
    Transform.y[eid] = pos.y;
    Transform.z[eid] = pos.z;
    Transform.rotY[eid] = Math.atan2(-pos.x, -pos.z);
    Health.hp[eid] = s.hp;
    Health.max[eid] = s.hp;
    Enemy.kind[eid] = kind;
    Enemy.state[eid] = AIState.Patrol;
    Enemy.stateTime[eid] = 0;
    Enemy.cooldown[eid] = 1 + Math.random();
    Enemy.targetX[eid] = pos.x;
    Enemy.targetZ[eid] = pos.z;
    Enemy.strafeDir[eid] = Math.random() < 0.5 ? -1 : 1;
    const mesh = createEnemyMesh(kind);
    castShadows(mesh);
    g.scene.scene.add(mesh);
    g.meshes.set(eid, mesh);
    const big = kind === EnemyKind.Char;
    g.bodies.set(eid, this.makeBody(pos.x, pos.y, pos.z, big ? 1.1 : 1.0, big ? 0.95 : 0.85));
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
      this.spawnEnemy(kind, new THREE.Vector3(x, g.arena!.groundHeight(x, z) + 2.2, z));
    });
    if (g.wave === 5) {
      g.hud.showWarning();
      g.hud.showTaunt('I am Char!');
    } else {
      g.hud.showBanner(`WAVE ${g.wave}`, 1600);
    }
  }

  // ---------- state transitions ----------

  private pause(): void {
    this.g.state = 'paused';
    this.g.input.releaseLock();
    this.g.hud.showScreen('pause');
  }

  private resume(): void {
    this.g.state = 'playing';
    this.g.hud.showScreen(null);
    this.g.input.requestLock();
  }

  private quitToTitle(): void {
    this.g.state = 'title';
    this.g.hud.setHudVisible(false);
    this.g.hud.showScreen('title');
  }

  private showUpgradeScreen(after: 'wave' | 'victory'): void {
    const g = this.g;
    g.state = 'upgrade';
    g.input.releaseLock();
    const cards = rollUpgrades(g);
    g.hud.showUpgrades(
      cards.map((c) => ({ id: c.id, name: c.name, desc: c.desc })),
      (id) => {
        const def = cards.find((c) => c.id === id)!;
        def.apply(g);
        g.taken.add(id);
        g.hud.showScreen(null);
        if (after === 'victory') {
          this.victory();
        } else {
          g.state = 'playing';
          g.input.requestLock();
          this.nextWave();
        }
      },
    );
  }

  private victory(): void {
    const g = this.g;
    g.state = 'victory';
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    const timeBonus = Math.max(0, 3000 - Math.floor(g.elapsed) * 10);
    const total = g.kills * 100 + timeBonus;
    g.hud.setScoreText(
      `SCORE: ${total}  (${g.kills} kills x 100 + time bonus ${timeBonus} — ${Math.floor(g.elapsed)}s)`,
    );
    g.hud.showScreen('victory');
  }

  private gameOver(): void {
    const g = this.g;
    g.state = 'gameover';
    g.input.releaseLock();
    g.hud.setHudVisible(false);
    g.hud.setGameOverText(`Wave ${g.wave} — ${g.kills} enemies destroyed`);
    g.hud.showScreen('gameover');
  }

  // ---------- main loop ----------

  start(): void {
    this.lastTime = performance.now();
    const frame = (now: number) => {
      const rawDt = (now - this.lastTime) / 1000;
      const dt = Math.min(0.05, rawDt);
      this.lastTime = now;
      this.update(dt, rawDt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private update(dt: number, rawDt: number): void {
    const g = this.g;
    const inCombat = g.state === 'playing' || g.state === 'cleared';

    if (inCombat) {
      g.elapsed += dt;
      // re-acquire pointer lock if the user clicked back in
      if (!g.input.locked && g.input.wasMousePressed(0)) g.input.requestLock();
      if (g.input.wasPressed('Escape') && !g.input.locked) {
        this.pause();
      } else {
        movementSystem(g, dt);
        aiSystem(g, dt);
        physicsSystem(g, dt);
        combatSystem(g, dt);

        // player death
        if (Health.hp[g.player.eid] <= 0) {
          spawnExplosion(
            g,
            new THREE.Vector3(Transform.x[g.player.eid], Transform.y[g.player.eid] + 1, Transform.z[g.player.eid]),
            2.5,
          );
          g.sfx.play('explosion');
          this.gameOver();
        }

        // wave clear -> 3s pause -> next wave / upgrades / victory
        if (g.state === 'playing' && enemyQuery(g.world).length === 0) {
          g.state = 'cleared';
          g.clearTimer = 3;
          g.hud.showBanner('WAVE CLEARED', 2600);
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
    }

    // preview camera orbits the suit on the title screen
    if (g.state === 'title') this.updatePreview(dt);

    // camera follows the player whenever a run exists
    if (g.arena && g.player.eid >= 0) {
      const eid = g.player.eid;
      const playerPos = new THREE.Vector3(Transform.x[eid], Transform.y[eid], Transform.z[eid]);
      const lockPos =
        g.player.lock >= 0
          ? new THREE.Vector3(Transform.x[g.player.lock], Transform.y[g.player.lock] + 1, Transform.z[g.player.lock])
          : null;
      const { dx, dy } = g.input.consumeMouseDelta();
      const useDelta = inCombat && g.input.locked;
      g.scene.updateCamera(playerPos, lockPos, useDelta ? dx : 0, useDelta ? dy : 0, dt);
      g.arena.update(dt, g.scene.camera, playerPos);
      renderSystem(g, inCombat ? dt : 0);
      this.updateHud(lockPos);
      if (inCombat && !g.quality.settled) {
        g.quality.sample(rawDt);
        if (g.quality.settled) this.refreshQualityUi();
      }
    }

    g.scene.render(dt);
    g.input.endFrame();
  }

  private updateHud(lockPos: THREE.Vector3 | null): void {
    const g = this.g;
    const P = g.player;
    let info = `HEAT +${P.weapon === 'rifle' ? CONST.weapons.rifle.heat : CONST.weapons.bazooka.heat}`;
    if (P.venting > 0) info = 'VENTING...';
    else if (P.overheat > 0) info = 'LOCKED';
    else if (P.charge >= 0) info = 'CHARGING';
    g.hud.update({
      hp: Health.hp[P.eid],
      hpMax: Health.max[P.eid],
      shield: P.shield,
      shieldMax: CONST.player.shield,
      heat: P.heat,
      boost: P.boost,
      boostMax: CONST.player.boostMax * g.upgrades.boostMax,
      wave: Math.max(1, g.wave),
      enemies: enemyQuery(g.world).length,
      weapon: P.weapon === 'rifle' ? 'BEAM RIFLE' : 'HYPER BAZOOKA',
      weaponInfo: info,
      overheat: P.overheat > 0,
    });
    if (lockPos) {
      const s = g.scene.worldToScreen(lockPos);
      g.hud.setReticle(s.x, s.y, !s.behind);
    } else {
      g.hud.setReticle(0, 0, false);
    }
    g.hud.setAimState(g.input.locked, P.lock >= 0);
  }
}
