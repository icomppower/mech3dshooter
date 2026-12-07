// Menu screens that are more than a couple of buttons: hangar briefing,
// loadout / key rebinding, and the result screen.
import { BOSSES } from '../boss';
import { SUITS } from '../player/suits';
import { LANGS, lang, setLang, t } from '../i18n';
import { CONST } from '../game/constants';
import { ACTIONS, SPECIALS, keyLabel, type Bindings } from '../systems/bindings';
import type { Input } from '../systems/input';
import type { DifficultyId } from '../game/types';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

// ---------- best times ----------

const BEST_KEY = 'gundam-arena.best';
type BestTable = Record<string, Partial<Record<DifficultyId, number>>>;

function readBest(): BestTable {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as BestTable;
  } catch {
    return {};
  }
}

export function bestTime(boss: string, difficulty: DifficultyId): number | null {
  return readBest()[boss]?.[difficulty] ?? null;
}

/** Record a clear time; returns true if it is a new best. */
export function submitTime(boss: string, difficulty: DifficultyId, seconds: number): boolean {
  const table = readBest();
  const prev = table[boss]?.[difficulty];
  if (prev !== undefined && prev <= seconds) return false;
  table[boss] = { ...table[boss], [difficulty]: seconds };
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(table));
  } catch {
    // ignore
  }
  return true;
}

// ---------- hangar ----------

export function renderHangar(selected: string, difficulty: DifficultyId, suit: string, onPick: (id: string) => void, onSuit: (id: string) => void): void {
  const holder = el('boss-cards');
  holder.innerHTML = '';
  for (const boss of BOSSES) {
    const btn = document.createElement('button');
    const locked = boss.create === null;
    btn.className = `card boss-card${locked ? ' locked' : ''}${boss.id === selected ? ' selected' : ''}`;
    btn.dataset.boss = boss.id;
    btn.disabled = locked;
    btn.innerHTML =
      `<span class="card-title">${t(boss.name)}</span>` +
      `<span class="card-desc">${t(boss.title)}</span><span class="card-desc">${t(boss.desc)}</span>`;
    if (!locked) btn.addEventListener('click', () => onPick(boss.id));
    holder.appendChild(btn);
  }
  const suits = el('suit-cards');
  suits.innerHTML = '';
  for (const def of SUITS) {
    const btn = document.createElement('button');
    btn.className = `quality-btn suit-btn${def.id === suit ? ' active' : ''}`;
    btn.dataset.suit = def.id;
    btn.innerHTML = `${def.name}<small>${t(def.title)}</small>`;
    btn.addEventListener('click', () => onSuit(def.id));
    suits.appendChild(btn);
  }
  const chosen = SUITS.find((d) => d.id === suit) ?? SUITS[0];
  el('suit-desc').textContent = t(chosen.desc);
  const D = CONST.boss.typhon.difficulty;
  document.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
    const id = btn.dataset.difficulty as DifficultyId;
    btn.classList.toggle('active', id === difficulty);
    const d = D[id];
    const pct = (v: number) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
    const note = id === 'hard' ? t('as designed') : t('boss dmg {a} · yours {b}', { a: pct(d.bossDamage), b: pct(d.playerDamage) });
    const best1 = bestTime(selected, id);
    btn.innerHTML = `${t(id.toUpperCase())}<small>${note}</small><small>${t('best {t}', { t: best1 === null ? '—' : formatTime(best1) })}</small>`;
  });
  const best = bestTime(selected, difficulty);
  el('best-time').textContent = t('BEST TIME ({d}): {t}', { d: t(difficulty.toUpperCase()), t: best === null ? '—' : formatTime(best) });
}

// ---------- loadout ----------

export function renderLoadout(bindings: Bindings, input: Input, onChange: () => void): void {
  const slots = el('loadout-slots');
  slots.innerHTML = '';
  let picked = -1;
  bindings.slots.forEach((id, i) => {
    const btn = document.createElement('button');
    btn.className = 'card slot-card';
    btn.dataset.slot = String(i);
    btn.innerHTML =
      `<span class="card-title">${keyLabel(bindings.keys[bindings.slotAction(i)])} · ${t(SPECIALS[id].name)}</span>` +
      `<span class="card-desc">${t(SPECIALS[id].desc)}</span>`;
    btn.addEventListener('click', () => {
      if (picked < 0) {
        picked = i;
        btn.classList.add('picked');
      } else {
        if (picked !== i) bindings.swapSlots(picked, i);
        onChange();
        renderLoadout(bindings, input, onChange);
      }
    });
    slots.appendChild(btn);
  });

  const keys = el('loadout-keys');
  keys.innerHTML = '';
  for (const action of ACTIONS) {
    const row = document.createElement('div');
    row.className = 'key-row';
    const label = document.createElement('span');
    label.textContent = actionLabel(action);
    const btn = document.createElement('button');
    btn.className = 'key-btn';
    btn.dataset.action = action.id;
    btn.textContent = keyLabel(bindings.keys[action.id]);
    btn.addEventListener('click', () => {
      btn.classList.add('listening');
      btn.textContent = t('PRESS…');
      input.captureNext((code) => {
        bindings.rebind(action.id, code);
        onChange();
        renderLoadout(bindings, input, onChange);
      });
    });
    row.append(label, btn);
    keys.appendChild(row);
  }
}

// ---------- result ----------

export interface ResultData {
  boss: string;
  bossName: string;
  difficulty: DifficultyId;
  time: number;
  damageTaken: number;
  damageDealt: number;
}

/** S/A/B/C from clear time and damage taken. */
export function gradeFor(time: number, damageTaken: number): 'S' | 'A' | 'B' | 'C' {
  if (time <= 300 && damageTaken <= 150) return 'S';
  if (time <= 390 && damageTaken <= 350) return 'A';
  if (time <= 480 && damageTaken <= 600) return 'B';
  return 'C';
}

export function showResult(r: ResultData): void {
  const isBest = submitTime(r.boss, r.difficulty, r.time);
  const best = bestTime(r.boss, r.difficulty) ?? r.time;
  el('result-title').textContent = t('{name} DESTROYED', { name: r.bossName });
  el('result-grade').textContent = gradeFor(r.time, r.damageTaken);
  el('result-stats').innerHTML =
    `<span>${t('DIFFICULTY')}</span><span>${t(r.difficulty.toUpperCase())}</span>` +
    `<span>${t('TIME')}</span><span>${formatTime(r.time)}</span>` +
    `<span>${t('DAMAGE TAKEN')}</span><span>${Math.round(r.damageTaken)}</span>` +
    `<span>${t('DAMAGE DEALT')}</span><span>${Math.round(r.damageDealt)}</span>` +
    `<span>${t('BEST TIME')}</span><span class="${isBest ? 'new-best' : ''}">${formatTime(best)}${isBest ? `  ${t('NEW BEST')}` : ''}</span>`;
}

// ---------- title: controls summary + language ----------

function actionLabel(a: { id: string; label: string }): string {
  return a.id.startsWith('slot') ? t('Special slot {n}', { n: a.id.slice(4) }) : t(a.label);
}

/** The controls list on the title screen: the live key bindings, or the touch layout. */
export function renderTitleControls(bindings: Bindings, touch: boolean): void {
  const k = (a: keyof Bindings['keys']) => keyLabel(bindings.keys[a]);
  const rows: [string, string][] = touch
    ? [
        [t('LEFT THUMB'), t('Move · drag far to boost')],
        [t('RIGHT THUMB'), t('Drag to look')],
        [t('FIRE'), t('Beam rifle (hold)')],
        [`${t('SABER')} / ${t('BZK')}`, t('Beam saber · bazooka')],
        [t('DASH'), t('Quick dash · hold: boost-jump')],
        [t('LOCK'), t('Next weak point (auto-locks)')],
        [t('TOP SLOTS'), t('Specials · hold MEGA to charge')],
      ]
    : [
        [k('rifle'), t('Beam rifle')],
        [k('saber'), t('Beam saber (3-hit combo)')],
        [k('bazooka'), t('Bazooka')],
        [`${k('slot1')} – ${k('slot5')}`, t('Specials')],
        [`${k('forward')} ${k('left')} ${k('back')} ${k('right')}`, t('Move')],
        [k('boost'), t('Boost walk')],
        [k('dash'), t('Quick dash · hold: boost-jump')],
        [k('lock'), t('Lock-on')],
        [k('vent'), t('Vent heat')],
        [k('loadout'), t('Loadout')],
      ];
  const grid = el('title-controls');
  grid.innerHTML = '';
  for (const [key, desc] of rows) {
    const a = document.createElement('span');
    a.className = 'ctrl-key';
    a.textContent = key;
    const b = document.createElement('span');
    b.className = 'ctrl-desc';
    b.textContent = desc;
    grid.append(a, b);
  }
  el('touch-note').textContent = touch ? t('Touch controls on. Plays best in landscape.') : '';
}

/** Language buttons (title screen and pause menu). */
export function renderLangRows(): void {
  document.querySelectorAll<HTMLElement>('.lang-row').forEach((row) => {
    row.innerHTML = '';
    for (const l of LANGS) {
      const btn = document.createElement('button');
      btn.className = `quality-btn lang-btn${l.id === lang() ? ' active' : ''}`;
      btn.dataset.lang = l.id;
      btn.textContent = l.label;
      btn.addEventListener('click', () => setLang(l.id));
      row.appendChild(btn);
    }
  });
}
