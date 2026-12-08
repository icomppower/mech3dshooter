// In-fight HUD: pure DOM over the overlays in index.html.

import { t } from '../i18n';

export interface SlotView {
  /** 0 = ready .. 1 = just used. */
  cooldown: number;
  ready: boolean;
  active: boolean;
  /** Optional 0..1 meter along the slot's bottom edge (Overload charge). */
  meter: number;
}

export interface HudData {
  hp: number;
  hpMax: number;
  shield: number;
  shieldMax: number;
  heat: number;
  boost: number;
  boostMax: number;
  dash: number;
  overheat: boolean;
  status: string;
  slots: SlotView[];
  topLine: string;
  subLine: string;
}

export interface BossView {
  name: string;
  /** 0..1 */
  hp: number;
  status: string;
  /** Phase thresholds as fractions, drawn as ticks on the bar. */
  marks: number[];
}

export interface UpgradeCard {
  id: string;
  name: string;
  desc: string;
}

export type ScreenName = 'title' | 'hangar' | 'upgrade' | 'pause' | 'loadout' | 'result' | 'gameover' | 'victory' | 'stage';

export interface CampaignView {
  ko: number;
  gear: { armor: number; rifle: number; cannon: number; saber: number };
  /** Seconds of Fury left. */
  fury: number;
  /** Bearing (0 = ahead) and distance to the objective. */
  arrow: { angle: number; dist: number } | null;
}

const SCREENS: ScreenName[] = ['title', 'hangar', 'upgrade', 'pause', 'loadout', 'result', 'gameover', 'victory', 'stage'];

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export class HUD {
  private hud = el('hud');
  private hpFill = el('hp-fill');
  private shieldFill = el('shield-fill');
  private heatFill = el('heat-fill');
  private boostFill = el('boost-fill');
  private dashPips = el('dash-pips');
  private slotsEl = el('slots');
  private waveText = el('wave-text');
  private enemyText = el('enemy-text');
  private statusText = el('status-text');
  private reticle = el('reticle');
  private lockLabel = el('lock-label');
  private crosshair = el('crosshair');
  private aimHint = el('aim-hint');
  private overheatOverlay = el('overheat-overlay');
  private warningBorder = el('warning-border');
  private warningText = el('warning-text');
  private damageFlash = el('damage-flash');
  private banner = el('banner');
  private taunt = el('taunt');
  private bossBar = el('boss-bar');
  private bossFill = el('boss-fill');
  private bossName = el('boss-name');
  private bossStatus = el('boss-status');
  private bossMarks = el('boss-marks');
  private campaignPanel = el('campaign-panel');
  private koNum = el('ko-num');
  private gearText = el('gear-text');
  private feedEl = el('pickup-feed');
  private objective = el('objective');
  private objectiveArrow = el('objective-arrow');
  private objectiveDist = el('objective-dist');
  private koShown = -1;
  private gearKey = '';
  private pipFills: HTMLElement[] = [];
  private slotEls: { root: HTMLElement; cd: HTMLElement; meter: HTMLElement }[] = [];
  private marksKey = '';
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

  /** (Re)build the dash pips and the five weapon slots. */
  setLayout(dashCharges: number, slots: { key: string; short: string }[]): void {
    this.dashPips.innerHTML = '';
    this.pipFills = [];
    for (let i = 0; i < dashCharges; i++) {
      const pip = document.createElement('div');
      pip.className = 'pip';
      const fill = document.createElement('i');
      pip.appendChild(fill);
      this.dashPips.appendChild(pip);
      this.pipFills.push(fill);
    }
    this.slotsEl.innerHTML = '';
    this.slotEls = slots.map((s) => {
      const root = document.createElement('div');
      root.className = 'slot';
      root.innerHTML = `<span class="slot-key">${s.key}</span><span class="slot-name">${s.short}</span>`;
      const cd = document.createElement('div');
      cd.className = 'slot-cd';
      const meter = document.createElement('div');
      meter.className = 'slot-meter';
      root.append(cd, meter);
      this.slotsEl.appendChild(root);
      return { root, cd, meter };
    });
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
    for (let i = 0; i < this.pipFills.length; i++) {
      this.pipFills[i].style.width = `${Math.max(0, Math.min(1, d.dash - i)) * 100}%`;
    }
    for (let i = 0; i < this.slotEls.length; i++) {
      const v = d.slots[i];
      const s = this.slotEls[i];
      if (!v) continue;
      s.cd.style.height = `${v.cooldown * 100}%`;
      s.meter.style.width = `${v.meter * 100}%`;
      s.root.classList.toggle('ready', v.ready);
      s.root.classList.toggle('active', v.active);
    }
    this.waveText.textContent = d.topLine;
    this.enemyText.textContent = d.subLine;
    this.statusText.textContent = d.status;
    this.overheatOverlay.classList.toggle('hidden', !d.overheat);
  }

  setBoss(view: BossView | null): void {
    this.bossBar.classList.toggle('hidden', view === null);
    if (!view) return;
    this.bossName.textContent = view.name;
    this.bossFill.style.width = `${Math.max(0, Math.min(1, view.hp)) * 100}%`;
    this.bossStatus.textContent = view.status;
    const key = view.marks.join(',');
    if (key !== this.marksKey) {
      this.marksKey = key;
      this.bossMarks.innerHTML = view.marks.map((m) => `<i style="left:${m * 100}%"></i>`).join('');
    }
  }

  /** Campaign readouts: K.O. count, gear levels, the arrow to the objective. Null hides them. */
  setCampaign(view: CampaignView | null): void {
    this.campaignPanel.classList.toggle('hidden', view === null);
    if (!view) {
      this.objective.classList.add('hidden');
      this.feedEl.innerHTML = '';
      this.koShown = -1;
      this.gearKey = '';
      return;
    }
    if (view.ko !== this.koShown) {
      this.koShown = view.ko;
      this.koNum.textContent = String(view.ko);
      // restart the pop
      this.koNum.classList.remove('pop');
      void this.koNum.offsetWidth;
      this.koNum.classList.add('pop');
    }
    const G = view.gear;
    const fury = view.fury > 0 ? Math.ceil(view.fury) : 0;
    const key = `${G.armor},${G.rifle},${G.cannon},${G.saber},${fury}`;
    if (key !== this.gearKey) {
      this.gearKey = key;
      this.gearText.innerHTML =
        `<span class="g-armor">${t('ARMOR')} ${G.armor}</span><span class="g-rifle">${t('RIFLE')} ${G.rifle}</span>` +
        `<span class="g-cannon">${t('CANNON')} ${G.cannon}</span><span class="g-saber">${t('SABER')} ${G.saber}</span>` +
        (fury > 0 ? `<span class="g-fury">${t('FURY')} ${fury}</span>` : '');
    }
    this.objective.classList.toggle('hidden', view.arrow === null);
    if (view.arrow) {
      this.objectiveArrow.style.transform = `rotate(${view.arrow.angle}rad)`;
      this.objectiveDist.textContent = `${Math.round(view.arrow.dist)} m`;
    }
  }

  /** One line in the pickup feed; fades on its own. */
  feed(text: string, kind: string): void {
    const line = document.createElement('div');
    line.className = `feed-line g-${kind}`;
    line.textContent = text;
    this.feedEl.prepend(line);
    while (this.feedEl.children.length > 4) this.feedEl.lastElementChild?.remove();
    setTimeout(() => line.remove(), 2600);
  }

  /** Quality line on the HUD, the Settings buttons, and the no-WebGPU note. */
  setQuality(text: string, mode: string, webgpu: boolean): void {
    el('quality-text').textContent = text;
    el('webgpu-note').classList.toggle('hidden', webgpu);
    document.querySelectorAll<HTMLButtonElement>('.quality-btn[data-quality]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === mode);
    });
  }

  setAimState(locked: boolean, hasLock: boolean): void {
    this.crosshair.style.display = locked && !hasLock ? 'block' : 'none';
    this.aimHint.style.display = !locked ? 'block' : 'none';
  }

  setReticle(x: number, y: number, visible: boolean, label = ''): void {
    this.reticle.style.display = visible ? 'block' : 'none';
    this.lockLabel.style.display = visible && label ? 'block' : 'none';
    if (visible) {
      this.reticle.style.transform = `translate(${x - 36}px, ${y - 36}px)`;
      this.lockLabel.textContent = label;
      this.lockLabel.style.transform = `translate(${x + 40}px, ${y - 8}px)`;
    }
  }

  showBanner(text: string, ms = 2500): void {
    this.banner.textContent = text;
    this.banner.classList.remove('hidden');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.add('hidden'), ms);
  }

  /** Radio callout line. */
  showTaunt(text: string, ms = 3000): void {
    this.taunt.textContent = `"${text}"`;
    this.taunt.classList.remove('hidden');
    if (this.tauntTimer) clearTimeout(this.tauntTimer);
    this.tauntTimer = setTimeout(() => this.taunt.classList.add('hidden'), ms);
  }

  showWarning(text = '', ms = 3500): void {
    this.warningText.textContent = text || t('WARNING');
    this.warningBorder.classList.remove('hidden');
    this.warningText.classList.remove('hidden');
    if (this.warnTimer) clearTimeout(this.warnTimer);
    this.warnTimer = setTimeout(() => {
      this.warningBorder.classList.add('hidden');
      this.warningText.classList.add('hidden');
    }, ms);
  }

  clearTransient(): void {
    for (const t of [this.bannerTimer, this.tauntTimer, this.warnTimer]) if (t) clearTimeout(t);
    for (const e of [this.banner, this.taunt, this.warningBorder, this.warningText]) e.classList.add('hidden');
  }

  flashDamage(): void {
    this.damageFlash.style.transition = 'none';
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
