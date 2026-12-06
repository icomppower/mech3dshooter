// Rebindable controls and the special-weapon loadout (which special sits on
// which of the five slots). Both persist in localStorage.

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'boost' | 'dash'
  | 'rifle' | 'saber' | 'bazooka'
  | 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'slot5'
  | 'lock' | 'vent' | 'loadout';

export type SpecialId = 'missiles' | 'drones' | 'megabeam' | 'shield' | 'overload';

export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'forward', label: 'Move forward' },
  { id: 'back', label: 'Move back' },
  { id: 'left', label: 'Strafe left' },
  { id: 'right', label: 'Strafe right' },
  { id: 'boost', label: 'Boost walk (hold)' },
  { id: 'dash', label: 'Quick dash / hold: boost-jump' },
  { id: 'rifle', label: 'Beam rifle' },
  { id: 'saber', label: 'Beam saber' },
  { id: 'bazooka', label: 'Bazooka' },
  { id: 'slot1', label: 'Special slot 1' },
  { id: 'slot2', label: 'Special slot 2' },
  { id: 'slot3', label: 'Special slot 3' },
  { id: 'slot4', label: 'Special slot 4' },
  { id: 'slot5', label: 'Special slot 5' },
  { id: 'lock', label: 'Lock-on / next weak point' },
  { id: 'vent', label: 'Vent heat' },
  { id: 'loadout', label: 'Loadout' },
];

export const SPECIALS: Record<SpecialId, { name: string; short: string; desc: string }> = {
  missiles: { name: 'Missile pod', short: 'MSL', desc: '8 homing missiles' },
  drones: { name: 'Remote drones', short: 'DRN', desc: '4 drones orbit and fire for 8 s' },
  megabeam: { name: 'Charged mega-beam', short: 'MEGA', desc: 'Hold 1.5 s, huge damage, heat +70' },
  shield: { name: 'Shield deflect', short: 'SHLD', desc: 'Timed block; perfect timing reflects beams' },
  overload: { name: 'Overload burst', short: 'OVR', desc: '10 s of no heat and faster boost' },
};

const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  boost: 'ShiftLeft', dash: 'Space',
  rifle: 'Mouse0', saber: 'Mouse2', bazooka: 'KeyQ',
  slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', slot4: 'Digit4', slot5: 'Digit5',
  lock: 'KeyE', vent: 'KeyR', loadout: 'Tab',
};
const DEFAULT_SLOTS: SpecialId[] = ['missiles', 'drones', 'megabeam', 'shield', 'overload'];
const STORAGE_KEY = 'gundam-arena.controls';

export function keyLabel(code: string): string {
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse1') return 'MMB';
  if (code === 'Mouse2') return 'RMB';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'Space') return 'SPACE';
  return code.replace('Arrow', '').toUpperCase();
}

export class Bindings {
  keys: Record<Action, string> = { ...DEFAULT_KEYS };
  slots: SpecialId[] = [...DEFAULT_SLOTS];

  constructor() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as { keys?: Record<string, string>; slots?: string[] };
      for (const a of ACTIONS) {
        const code = data.keys?.[a.id];
        if (typeof code === 'string') this.keys[a.id] = code;
      }
      const slots = data.slots ?? [];
      const valid = slots.length === 5 && DEFAULT_SLOTS.every((s) => slots.includes(s));
      if (valid) this.slots = slots as SpecialId[];
    } catch {
      // corrupt or unavailable storage: defaults
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ keys: this.keys, slots: this.slots }));
    } catch {
      // ignore
    }
  }

  /** Bind `code` to `action`; if another action used it, the two swap. */
  rebind(action: Action, code: string): void {
    if (code === 'Escape') return; // reserved for pause
    const other = ACTIONS.find((a) => a.id !== action && this.keys[a.id] === code);
    if (other) this.keys[other.id] = this.keys[action];
    this.keys[action] = code;
    this.save();
  }

  swapSlots(a: number, b: number): void {
    [this.slots[a], this.slots[b]] = [this.slots[b], this.slots[a]];
    this.save();
  }

  reset(): void {
    this.keys = { ...DEFAULT_KEYS };
    this.slots = [...DEFAULT_SLOTS];
    this.save();
  }

  /** Key currently assigned to a special (via the slot it sits on). */
  slotAction(index: number): Action {
    return `slot${index + 1}` as Action;
  }
}
