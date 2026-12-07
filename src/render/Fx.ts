// Game-feel feedback hub: ground scorches, smoke, cover damage, damage
// numbers, camera shake, hit-stop and full-screen flashes all go through here
// so gameplay code stays unaware of how they are drawn.
import { t } from '../i18n';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { ArenaInfo } from '../arena/DesertArena';
import type { SceneManager } from '../game/SceneManager';
import { Decals } from './Decals';
import { Smoke } from './Smoke';

export type ImpactKind = 'beam' | 'blast' | 'megabeam' | 'stomp';

const NUMBER_POOL = 28;

interface FloatingNumber {
  el: HTMLElement;
  pos: THREE.Vector3;
  age: number;
  live: boolean;
  off: number;
}

export class Fx {
  /** Remaining hit-stop frames; the sim is frozen while > 0. */
  hitStopFrames = 0;
  /** Camera shake amount, decays over time. */
  trauma = 0;
  /** Heat shimmer amount for the post chain, decays over time. */
  heat = 0;

  private time = uniform(0);
  private decals: Decals | null = null;
  private smoke: Smoke | null = null;
  private numbers: FloatingNumber[] = [];
  private nextNumber = 0;
  private flashEl = document.getElementById('screen-flash');
  private flashLevel = 0;
  private flashRate = 2;

  /** Without arguments this is an inert hub (menus, before a run exists). */
  constructor(private view?: SceneManager, scene?: THREE.Scene, private arena?: ArenaInfo) {
    const holder = document.getElementById('damage-numbers');
    if (holder) {
      holder.innerHTML = '';
      for (let i = 0; i < NUMBER_POOL; i++) {
        const el = document.createElement('div');
        el.className = 'dmg';
        el.style.display = 'none';
        holder.appendChild(el);
        this.numbers.push({ el, pos: new THREE.Vector3(), age: 0, live: false, off: 0 });
      }
    }
    if (this.flashEl) this.flashEl.style.opacity = '0';
    if (!scene || !arena) return;
    this.decals = new Decals(this.time, arena.groundHeight);
    this.smoke = new Smoke(this.time, arena.sunDir, arena.wind);
    scene.add(this.decals.mesh, this.smoke.mesh);
    arena.onRuinDestroyed = (center, size, broke) => {
      const base = center.clone();
      base.y = arena.groundHeight(base.x, base.z) + 1;
      this.smoke?.add(base);
      this.decals?.add(base.x, base.z, size * 2.2, 5, 0.8);
      if (broke) this.shake(0.3);
    };
  }

  /**
   * Something hit the world at `pos`. Leaves a mark if it is on the ground,
   * and damages cover nearby. `ruinDamage` overrides the default cover damage.
   */
  impact(pos: THREE.Vector3, kind: ImpactKind, size = 1, ruinDamage?: number): void {
    const arena = this.arena;
    if (!arena || !this.decals) return;
    const onGround = pos.y - arena.groundHeight(pos.x, pos.z) < 3;
    switch (kind) {
      case 'beam':
        if (onGround) this.decals.add(pos.x, pos.z, 1.7 * size, 1.2, 0.7);
        arena.damageRuins(pos, 1.5, ruinDamage ?? 12);
        break;
      case 'blast':
        if (onGround) this.decals.add(pos.x, pos.z, 5.5 * size, 3.5, 0.85);
        arena.damageRuins(pos, 4.5 * size, ruinDamage ?? 140 * size);
        break;
      case 'megabeam':
        // a glowing trench that takes a long time to cool
        if (onGround) this.decals.add(pos.x, pos.z, 4.6 * size, 10, 0.95);
        arena.damageRuins(pos, 3 * size, ruinDamage ?? 110 * size);
        this.heat = Math.min(1, this.heat + 0.25);
        if (size >= 2.2 || Math.random() < 0.03) {
          const base = pos.clone();
          base.y = arena.groundHeight(pos.x, pos.z) + 0.5;
          this.smoke?.add(base);
        }
        break;
      case 'stomp':
        if (onGround) this.decals.add(pos.x, pos.z, 8.5 * size, 0, 0.42);
        arena.damageRuins(pos, 4.5 * size, ruinDamage ?? 9999);
        break;
    }
  }

  damageNumber(pos: THREE.Vector3, amount: number, weak = false): void {
    if (this.numbers.length === 0) return;
    const n = this.numbers[this.nextNumber];
    this.nextNumber = (this.nextNumber + 1) % this.numbers.length;
    n.pos.copy(pos);
    n.pos.x += (Math.random() - 0.5) * 2;
    n.pos.y += 1 + Math.random();
    n.age = 0;
    n.live = true;
    // fan out on screen so a burst of hits does not pile into one unreadable blob
    n.off = (Math.random() - 0.5) * 90;
    n.el.textContent = amount <= 0 ? t('NO EFFECT') : String(Math.round(amount));
    n.el.className = `dmg${weak ? ' weak' : ''}${amount <= 0 ? ' zero' : ''}`;
    n.el.style.display = 'block';
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  hitStop(frames: number): void {
    this.hitStopFrames = Math.max(this.hitStopFrames, frames);
  }

  /** White-out that fades over `seconds`; strength 1 hides the whole frame. */
  flash(strength: number, seconds = 0.5): void {
    this.flashLevel = Math.max(this.flashLevel, Math.min(1, strength));
    this.flashRate = this.flashLevel / Math.max(0.05, seconds);
  }

  stats(): { decals: number; smoke: number } {
    return { decals: this.decals?.total ?? 0, smoke: this.smoke?.count ?? 0 };
  }

  /** `frameDt` drives screen-space feedback, `simDt` the things that live in the world. */
  update(frameDt: number, simDt = frameDt): void {
    this.time.value += simDt;
    this.trauma = Math.max(0, this.trauma - frameDt * 1.6);
    this.heat = Math.max(0, this.heat - frameDt * 0.7);
    if (this.flashEl) {
      this.flashLevel = Math.max(0, this.flashLevel - this.flashRate * frameDt);
      this.flashEl.style.opacity = this.flashLevel.toFixed(3);
    }
    if (!this.view) return;
    for (const n of this.numbers) {
      if (!n.live) continue;
      n.age += frameDt;
      if (n.age > 0.9) {
        n.live = false;
        n.el.style.display = 'none';
        continue;
      }
      const s = this.view.worldToScreen(n.pos);
      if (s.behind) {
        n.el.style.display = 'none';
        continue;
      }
      n.el.style.display = 'block';
      n.el.style.transform = `translate(${(s.x + n.off).toFixed(0)}px, ${(s.y - n.age * 46).toFixed(0)}px) translate(-50%, -50%)`;
      n.el.style.opacity = String(Math.min(1, (0.9 - n.age) * 3));
    }
  }

  dispose(): void {
    this.decals?.dispose();
    this.smoke?.dispose();
    for (const n of this.numbers) n.el.style.display = 'none';
    if (this.flashEl) this.flashEl.style.opacity = '0';
  }
}
