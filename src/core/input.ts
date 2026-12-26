/** Keyboard + mouse. Uses pointer lock when it is allowed and falls back to plain mouse movement. */
export class Input {
  down = new Set<string>();
  private pressed = new Set<string>();
  /** Mouse travel since last read, in pixels. */
  dx = 0; dy = 0; wheel = 0;
  buttons = 0;
  private clicked = 0;
  mx = 0; my = 0;
  /** Edge push used when pointer lock is not available. */
  edgeX = 0; edgeY = 0;
  locked = false;
  lockFailed = false; private refused = 0;
  wantLock = false;
  onLockLost: (() => void) | null = null;
  onKey: ((code: string, e: KeyboardEvent) => void) | null = null;
  onPointer: ((type: 'move' | 'down' | 'up', x: number, y: number, button: number) => void) | null = null;
  onWheel: ((dy: number) => void) | null = null;
  onGesture: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const c = e.code;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash'].includes(c)) e.preventDefault();
      if ((e.ctrlKey || e.metaKey) && this.wantLock) e.preventDefault();
      this.onGesture?.();
      if (!e.repeat) {
        this.down.add(c); this.pressed.add(c);
        this.onKey?.(c, e);
      }
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => { this.down.clear(); this.buttons = 0; });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked) {
        // Some browsers report one huge delta right after locking.
        if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) { this.dx += e.movementX; this.dy += e.movementY; }
      } else {
        if (this.wantLock) { this.dx += e.clientX - this.mx; this.dy += e.clientY - this.my; }
        this.mx = e.clientX; this.my = e.clientY;
        const w = window.innerWidth, h = window.innerHeight;
        const push = (v: number, s: number) => (v < s * 0.12 ? -(1 - v / (s * 0.12)) : v > s * 0.88 ? (v - s * 0.88) / (s * 0.12) : 0);
        this.edgeX = push(e.clientX, w); this.edgeY = push(e.clientY, h);
        this.onPointer?.('move', e.clientX, e.clientY, -1);
      }
    });
    window.addEventListener('mousedown', (e) => {
      this.onGesture?.();
      this.buttons |= 1 << e.button; this.clicked |= 1 << e.button;
      if (e.button === 1) e.preventDefault();
      if (!this.locked) { this.mx = e.clientX; this.my = e.clientY; this.onPointer?.('down', e.clientX, e.clientY, e.button); }
      if (this.wantLock && !this.locked) this.requestLock();
    });
    window.addEventListener('mouseup', (e) => {
      this.buttons &= ~(1 << e.button);
      if (!this.locked) this.onPointer?.('up', e.clientX, e.clientY, e.button);
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); this.onWheel?.(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.el;
      if (this.locked) { this.lockFailed = false; this.refused = 0; }
      if (was && !this.locked && this.wantLock) this.onLockLost?.();
    });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; this.refused++; });
  }

  requestLock() {
    if (this.locked || this.refused > 2) return;
    try {
      const p = this.el.requestPointerLock?.() as unknown as Promise<void> | undefined;
      p?.catch?.(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  }
  capture() { this.wantLock = true; this.dx = this.dy = 0; this.requestLock(); }
  release() {
    this.wantLock = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }
  held(code: string) { return this.down.has(code); }
  /** True once per key press. */
  hit(code: string) { return this.pressed.has(code); }
  button(b: number) { return (this.buttons & (1 << b)) !== 0; }
  buttonHit(b: number) { return (this.clicked & (1 << b)) !== 0; }
  endFrame() { this.pressed.clear(); this.clicked = 0; this.dx = this.dy = 0; this.wheel = 0; }
  reset() { this.down.clear(); this.buttons = 0; this.endFrame(); }
}
