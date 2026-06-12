export class Input {
  private keys = new Set<string>();
  private pressedThisFrame = new Set<string>();
  private mouseDown = new Set<number>();
  private mousePressedThisFrame = new Set<number>();
  mouseDX = 0;
  mouseDY = 0;
  onLockLost: (() => void) | null = null;

  private el: HTMLElement;

  constructor(el: HTMLElement) {
    this.el = el;
    window.addEventListener('keydown', (e) => {
      if (!this.keys.has(e.code)) this.pressedThisFrame.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ShiftLeft', 'ShiftRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    el.addEventListener('mousedown', (e) => {
      if (!this.mouseDown.has(e.button)) this.mousePressedThisFrame.add(e.button);
      this.mouseDown.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.mouseDown.delete(e.button));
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

  requestLock(): void {
    if (document.pointerLockElement !== this.el) this.el.requestPointerLock();
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  wasPressed(code: string): boolean {
    return this.pressedThisFrame.has(code);
  }

  isMouseDown(button: number): boolean {
    return this.mouseDown.has(button);
  }

  wasMousePressed(button: number): boolean {
    return this.mousePressedThisFrame.has(button);
  }

  /** Read and reset accumulated mouse deltas. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  endFrame(): void {
    this.pressedThisFrame.clear();
    this.mousePressedThisFrame.clear();
  }
}
