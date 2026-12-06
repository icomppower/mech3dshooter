import type { Action, Bindings } from './bindings';

/** Keyboard + mouse state. Mouse buttons appear as codes Mouse0/Mouse1/Mouse2. */
export class Input {
  private keys = new Set<string>();
  private pressedThisFrame = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  onLockLost: (() => void) | null = null;
  /** While true, bound actions read as idle (trailer camera owns the keys). */
  suppressed = false;
  /** Debug/autopilot: behave as if the pointer were locked. */
  forceLocked = false;
  /** When set, the next key/button goes here instead of the game (rebinding). */
  private capture: ((code: string) => void) | null = null;

  private el: HTMLElement;

  constructor(el: HTMLElement, readonly bindings: Bindings) {
    this.el = el;
    window.addEventListener('keydown', (e) => {
      if (this.capture) {
        const cb = this.capture;
        this.capture = null;
        e.preventDefault();
        cb(e.code);
        return;
      }
      if (!this.keys.has(e.code)) this.pressedThisFrame.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ShiftLeft', 'ShiftRight', 'Tab', 'F9', 'F10'].includes(e.code)) e.preventDefault();
      if (e.code.startsWith('Digit') && document.pointerLockElement === this.el) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousedown', (e) => {
      const code = `Mouse${e.button}`;
      if (this.capture) {
        const cb = this.capture;
        this.capture = null;
        e.preventDefault();
        e.stopPropagation();
        cb(code);
        return;
      }
      if (e.target !== this.el) return;
      if (!this.keys.has(code)) this.pressedThisFrame.add(code);
      this.keys.add(code);
    }, true);
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === this.el) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.el && this.onLockLost) this.onLockLost();
    });
  }

  captureNext(cb: (code: string) => void): void {
    this.capture = cb;
  }

  requestLock(): void {
    if (document.pointerLockElement !== this.el) void this.el.requestPointerLock();
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  get locked(): boolean {
    return this.forceLocked || document.pointerLockElement === this.el;
  }

  /** Debug/autopilot: synthesize a key or mouse-button state. */
  inject(code: string, down: boolean): void {
    if (down) {
      if (!this.keys.has(code)) this.pressedThisFrame.add(code);
      this.keys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  wasPressed(code: string): boolean {
    return this.pressedThisFrame.has(code);
  }

  /** Bound action held. */
  down(action: Action): boolean {
    return !this.suppressed && this.keys.has(this.bindings.keys[action]);
  }

  /** Bound action pressed this frame. */
  pressed(action: Action): boolean {
    return !this.suppressed && this.pressedThisFrame.has(this.bindings.keys[action]);
  }

  /** Read and reset accumulated mouse deltas. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** Drop held keys (e.g. when a menu opens) so nothing sticks. */
  clear(): void {
    this.keys.clear();
    this.pressedThisFrame.clear();
  }

  endFrame(): void {
    this.pressedThisFrame.clear();
  }
}
