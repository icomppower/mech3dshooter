// Menu screens that are more than a couple of buttons: hangar briefing,
// loadout / key rebinding, and the result screen.
import { BOSSES } from '../boss';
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

export function renderHangar(selected: string, difficulty: DifficultyId, onPick: (id: string) => void): void {
  const holder = el('boss-cards');
  holder.innerHTML = '';
  for (const boss of BOSSES) {
    const btn = document.createElement('button');
    const locked = boss.create === null;
    btn.className = `card boss-card${locked ? ' locked' : ''}${boss.id === selected ? ' selected' : ''}`;
    btn.dataset.boss = boss.id;
    btn.disabled = locked;
    btn.innerHTML =
      `<span class="card-title">${boss.name}</span>` +
      `<span class="card-desc">${boss.title}</span><span class="card-desc">${boss.desc}</span>`;
    if (!locked) btn.addEventListener('click', () => onPick(boss.id));
    holder.appendChild(btn);
  }
  const D = CONST.boss.typhon.difficulty;
  document.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((btn) => {
    const id = btn.dataset.difficulty as DifficultyId;
    btn.classList.toggle('active', id === difficulty);
    const d = D[id];
    const pct = (v: number) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
    const note = id === 'hard' ? 'as designed' : `boss dmg ${pct(d.bossDamage)} · yours ${pct(d.playerDamage)}`;
    const t = bestTime(selected, id);
    btn.innerHTML = `${id.toUpperCase()}<small>${note}</small><small>best ${t === null ? '—' : formatTime(t)}</small>`;
  });
  const best = bestTime(selected, difficulty);
  el('best-time').textContent = best === null ? `BEST TIME (${difficulty.toUpperCase()}): —` : `BEST TIME (${difficulty.toUpperCase()}): ${formatTime(best)}`;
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
      `<span class="card-title">${keyLabel(bindings.keys[bindings.slotAction(i)])} · ${SPECIALS[id].name}</span>` +
      `<span class="card-desc">${SPECIALS[id].desc}</span>`;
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
    label.textContent = action.label;
    const btn = document.createElement('button');
    btn.className = 'key-btn';
    btn.dataset.action = action.id;
    btn.textContent = keyLabel(bindings.keys[action.id]);
    btn.addEventListener('click', () => {
      btn.classList.add('listening');
      btn.textContent = 'PRESS…';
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
  el('result-title').textContent = `${r.bossName} DESTROYED`;
  el('result-grade').textContent = gradeFor(r.time, r.damageTaken);
  el('result-stats').innerHTML =
    `<span>DIFFICULTY</span><span>${r.difficulty.toUpperCase()}</span>` +
    `<span>TIME</span><span>${formatTime(r.time)}</span>` +
    `<span>DAMAGE TAKEN</span><span>${Math.round(r.damageTaken)}</span>` +
    `<span>DAMAGE DEALT</span><span>${Math.round(r.damageDealt)}</span>` +
    `<span>BEST TIME</span><span class="${isBest ? 'new-best' : ''}">${formatTime(best)}${isBest ? '  NEW BEST' : ''}</span>`;
}
