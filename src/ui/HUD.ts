// All HUD/menu work is pure DOM manipulation over the overlays in index.html.

export interface HudData {
  hp: number;
  hpMax: number;
  shield: number;
  shieldMax: number;
  heat: number;
  boost: number;
  boostMax: number;
  wave: number;
  enemies: number;
  weapon: string;
  weaponInfo: string;
  overheat: boolean;
}

export interface UpgradeCard {
  id: string;
  name: string;
  desc: string;
}

type ScreenName = 'title' | 'upgrade' | 'pause' | 'gameover' | 'victory';

const SCREENS: ScreenName[] = ['title', 'upgrade', 'pause', 'gameover', 'victory'];

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export class HUD {
  private hud = el('hud');
  private hpFill = el('hp-fill');
  private shieldFill = el('shield-fill');
  private heatFill = el('heat-fill');
  private boostFill = el('boost-fill');
  private waveText = el('wave-text');
  private enemyText = el('enemy-text');
  private weaponName = el('weapon-name');
  private weaponInfo = el('weapon-info');
  private reticle = el('reticle');
  private crosshair = el('crosshair');
  private aimHint = el('aim-hint');
  private overheatOverlay = el('overheat-overlay');
  private warningBorder = el('warning-border');
  private warningText = el('warning-text');
  private damageFlash = el('damage-flash');
  private banner = el('banner');
  private taunt = el('taunt');
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private tauntTimer: ReturnType<typeof setTimeout> | null = null;
  private warnTimer: ReturnType<typeof setTimeout> | null = null;

  setHudVisible(visible: boolean): void {
    this.hud.classList.toggle('hidden', !visible);
  }

  showScreen(name: ScreenName | null): void {
    for (const s of SCREENS) {
      el(`screen-${s}`).classList.toggle('hidden', s !== name);
    }
  }

  update(d: HudData): void {
    const hpPct = Math.max(0, d.hp / d.hpMax);
    this.hpFill.style.width = `${hpPct * 100}%`;
    this.hpFill.className = `fill ${hpPct > 0.55 ? 'hp-green' : hpPct > 0.25 ? 'hp-yellow' : 'hp-red'}`;
    this.shieldFill.style.width = `${Math.max(0, (d.shield / d.shieldMax) * 100)}%`;
    const heatPct = Math.min(1, d.heat / 100);
    this.heatFill.style.width = `${heatPct * 100}%`;
    this.heatFill.className = `fill ${heatPct > 0.85 ? 'heat-red' : heatPct > 0.55 ? 'heat-orange' : 'heat-blue'}`;
    this.boostFill.style.width = `${Math.max(0, (d.boost / d.boostMax) * 100)}%`;
    this.waveText.textContent = `WAVE ${d.wave}/5`;
    this.enemyText.textContent = `ENEMIES: ${d.enemies}`;
    this.weaponName.textContent = d.weapon;
    this.weaponInfo.textContent = d.weaponInfo;
    this.overheatOverlay.classList.toggle('hidden', !d.overheat);
  }

  /** Quality line on the HUD, the Settings buttons, and the no-WebGPU note. */
  setQuality(text: string, mode: string, webgpu: boolean): void {
    el('quality-text').textContent = text;
    el('webgpu-note').classList.toggle('hidden', webgpu);
    document.querySelectorAll<HTMLButtonElement>('.quality-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === mode);
    });
  }

  setAimState(locked: boolean, hasLock: boolean): void {
    this.crosshair.style.display = locked && !hasLock ? 'block' : 'none';
    this.aimHint.style.display = !locked ? 'block' : 'none';
  }

  setReticle(x: number, y: number, visible: boolean): void {
    this.reticle.style.display = visible ? 'block' : 'none';
    if (visible) this.reticle.style.transform = `translate(${x - 36}px, ${y - 36}px)`;
  }

  showBanner(text: string, ms = 2500): void {
    this.banner.textContent = text;
    this.banner.classList.remove('hidden');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.add('hidden'), ms);
  }

  showTaunt(text: string, ms = 3000): void {
    this.taunt.textContent = `"${text}"`;
    this.taunt.classList.remove('hidden');
    if (this.tauntTimer) clearTimeout(this.tauntTimer);
    this.tauntTimer = setTimeout(() => this.taunt.classList.add('hidden'), ms);
  }

  showWarning(ms = 3500): void {
    this.warningBorder.classList.remove('hidden');
    this.warningText.classList.remove('hidden');
    if (this.warnTimer) clearTimeout(this.warnTimer);
    this.warnTimer = setTimeout(() => {
      this.warningBorder.classList.add('hidden');
      this.warningText.classList.add('hidden');
    }, ms);
  }

  flashDamage(): void {
    this.damageFlash.style.opacity = '1';
    requestAnimationFrame(() => {
      this.damageFlash.style.transition = 'opacity 0.4s ease-out';
      this.damageFlash.style.opacity = '0';
    });
  }

  showUpgrades(cards: UpgradeCard[], onPick: (id: string) => void): void {
    const holder = el('upgrade-cards');
    holder.innerHTML = '';
    for (const c of cards) {
      const btn = document.createElement('button');
      btn.className = 'card';
      btn.innerHTML = `<span class="card-title">${c.name}</span><span class="card-desc">${c.desc}</span>`;
      btn.addEventListener('click', () => onPick(c.id));
      holder.appendChild(btn);
    }
    this.showScreen('upgrade');
  }

  setGameOverText(text: string): void {
    el('gameover-text').textContent = text;
  }

  setScoreText(text: string): void {
    el('score-text').textContent = text;
  }
}
