// On-screen controls for touch devices. A floating stick on the left moves the
// suit (drag past the ring to boost), dragging anywhere on the right looks
// around, and the buttons feed the same bound actions the keyboard does.
// Every button also steers the camera while held, so firing never costs aim.

import type { Action, Bindings } from '../systems/bindings';
import type { Input } from '../systems/input';

const STICK_RADIUS = 46;
const BOOST_RADIUS = 78; // drag this far from the stick centre to boost
const DEADZONE = 0.28;
const LOOK_SCALE = 1.7; // touch pixels -> mouse pixels

interface ButtonDef {
  id: string;
  label: string;
  action: Action;
}

const BUTTONS: ButtonDef[] = [
  { id: 'fire', label: 'FIRE', action: 'rifle' },
  { id: 'dash', label: 'DASH', action: 'dash' },
  { id: 'saber', label: 'SABER', action: 'saber' },
  { id: 'bazooka', label: 'BZK', action: 'bazooka' },
  { id: 'lock', label: 'LOCK', action: 'lock' },
  { id: 'vent', label: 'VENT', action: 'vent' },
];

type Owner =
  | { kind: 'stick' }
  | { kind: 'look' }
  | { kind: 'action'; action: Action; el: HTMLElement };

export class TouchControls {
  private root: HTMLElement;
  private stickBase: HTMLElement;
  private stickKnob: HTMLElement;
  private owners = new Map<number, Owner & { x: number; y: number }>();
  private stickOrigin = { x: 0, y: 0 };
  private held = new Map<Action, number>();
  private active = false;
  /** Stick state, for checks. */
  stick = { x: 0, y: 0, boost: false };

  constructor(
    private input: Input,
    private bindings: Bindings,
    private onPause: () => void,
  ) {
    document.body.classList.add('touch');
    const root = document.createElement('div');
    root.id = 'touch';
    root.className = 'hidden';
    root.innerHTML =
      '<div id="touch-move"></div><div id="touch-look"></div>' +
      '<div id="touch-stick"><i></i></div>' +
      BUTTONS.map((b) => `<button class="tbtn" id="tbtn-${b.id}" data-action="${b.action}" data-i18n>${b.label}</button>`).join('') +
      '<button class="tbtn" id="tbtn-pause" aria-label="Pause">II</button>';
    document.body.appendChild(root);
    this.root = root;
    this.stickBase = root.querySelector('#touch-stick')!;
    this.stickKnob = this.stickBase.querySelector('i')!;

    const opts = { passive: false } as const;
    root.addEventListener('touchstart', (e) => this.onStart(e), opts);
    root.addEventListener('touchmove', (e) => this.onMove(e), opts);
    root.addEventListener('touchend', (e) => this.onEnd(e), opts);
    root.addEventListener('touchcancel', (e) => this.onEnd(e), opts);
    root.querySelector('#tbtn-pause')!.addEventListener('click', () => onPause());

    // the five special slots double as buttons (hold for the mega-beam); they move
    // into this layer so the look/move zones do not cover them
    root.appendChild(document.getElementById('slots')!);

    // no pinch-zoom, double-tap zoom or long-press menu over the game
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Show the controls during a fight; hiding releases everything held. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.root.classList.toggle('hidden', !on);
    if (!on) this.releaseAll();
  }

  /** Fullscreen + landscape where the browser allows it (Android); a no-op elsewhere. */
  enterImmersive(): void {
    try {
      const el = document.documentElement as HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };
      const lock = () => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape')?.catch(() => undefined);
      if (document.fullscreenElement) void lock();
      else el.requestFullscreen?.({ navigationUI: 'hide' })?.then(lock)?.catch(() => undefined);
    } catch {
      // not available: play in the page as it is
    }
  }

  private press(action: Action, down: boolean): void {
    const n = (this.held.get(action) ?? 0) + (down ? 1 : -1);
    this.held.set(action, Math.max(0, n));
    if (down && n === 1) this.input.inject(this.bindings.keys[action], true);
    if (!down && n <= 0) this.input.inject(this.bindings.keys[action], false);
  }

  private setStick(x: number, y: number, boost: boolean): void {
    const next = { x, y, boost };
    const flags = (s: { x: number; y: number; boost: boolean }): [Action, boolean][] => [
      ['right', s.x > DEADZONE],
      ['left', s.x < -DEADZONE],
      ['back', s.y > DEADZONE],
      ['forward', s.y < -DEADZONE],
      ['boost', s.boost],
    ];
    const before = flags(this.stick);
    const after = flags(next);
    for (let i = 0; i < after.length; i++) {
      if (before[i][1] !== after[i][1]) this.press(after[i][0], after[i][1]);
    }
    this.stick = next;
    this.stickKnob.style.transform = `translate(${x * STICK_RADIUS}px, ${y * STICK_RADIUS}px)`;
    this.stickBase.classList.toggle('boost', boost);
  }

  private onStart(e: TouchEvent): void {
    if (!this.active) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const target = t.target as HTMLElement;
      const slot = target.closest<HTMLElement>('.slot');
      const btn = target.closest<HTMLElement>('.tbtn[data-action]');
      let owner: Owner;
      if (slot) {
        const index = Array.from(slot.parentElement!.children).indexOf(slot);
        owner = { kind: 'action', action: this.bindings.slotAction(index), el: slot };
      } else if (btn) {
        owner = { kind: 'action', action: btn.dataset.action as Action, el: btn };
      } else if (target.id === 'touch-move' && ![...this.owners.values()].some((o) => o.kind === 'stick')) {
        owner = { kind: 'stick' };
        this.stickOrigin = { x: t.clientX, y: t.clientY };
        this.stickBase.style.left = `${t.clientX}px`;
        this.stickBase.style.top = `${t.clientY}px`;
        this.stickBase.classList.add('on');
      } else if (target.id === 'touch-look' || target.id === 'touch-move') {
        owner = { kind: 'look' };
      } else {
        if (target.id === 'tbtn-pause') this.onPause();
        continue;
      }
      if (owner.kind === 'action') {
        owner.el.classList.add('down');
        this.press(owner.action, true);
      }
      this.owners.set(t.identifier, { ...owner, x: t.clientX, y: t.clientY });
    }
  }

  private onMove(e: TouchEvent): void {
    if (!this.active) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const o = this.owners.get(t.identifier);
      if (!o) continue;
      if (o.kind === 'stick') {
        const dx = t.clientX - this.stickOrigin.x;
        const dy = t.clientY - this.stickOrigin.y;
        const len = Math.hypot(dx, dy);
        const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
        this.setStick((dx * k) / STICK_RADIUS, (dy * k) / STICK_RADIUS, len > BOOST_RADIUS);
      } else {
        // look zone, and any held button: the thumb keeps steering the camera
        this.input.addLook((t.clientX - o.x) * LOOK_SCALE, (t.clientY - o.y) * LOOK_SCALE);
      }
      o.x = t.clientX;
      o.y = t.clientY;
    }
  }

  private onEnd(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const o = this.owners.get(t.identifier);
      if (!o) continue;
      this.owners.delete(t.identifier);
      if (o.kind === 'stick') {
        this.setStick(0, 0, false);
        this.stickBase.classList.remove('on');
      } else if (o.kind === 'action') {
        o.el.classList.remove('down');
        this.press(o.action, false);
      }
    }
  }

  private releaseAll(): void {
    for (const o of this.owners.values()) if (o.kind === 'action') o.el.classList.remove('down');
    this.owners.clear();
    this.setStick(0, 0, false);
    this.stickBase.classList.remove('on');
    for (const [action, n] of this.held) if (n > 0) this.input.inject(this.bindings.keys[action], false);
    this.held.clear();
  }
}
