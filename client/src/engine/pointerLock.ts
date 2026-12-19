/** Central pointer-lock policy (desktop only). The game declares when it WANTS the lock (in a run, no panel/modal/overlay open);
 *  this module acquires it as soon as that becomes true and retries on the next click/key anywhere, because browsers only
 *  allow requestPointerLock from a user gesture (and Chrome blocks an immediate re-lock after Esc for ~1 s). */
export interface LockTarget { requestPointerLock(): Promise<boolean> | boolean | void; exitPointerLock(): void }

export class PointerLock {
  private wasWanting = false;
  private cleanups: (() => void)[] = [];
  /** Test/diagnostic counters. */
  calls = 0;
  constructor(private el: HTMLElement, private tgt: LockTarget, private want: () => boolean, private onHint: (show: boolean) => void, private enabled: boolean) {
    if (!enabled) return;
    const retry = () => { if (this.want() && !this.isLocked()) this.acquire(); };
    // capture phase so stopPropagation() in a panel's Close handler cannot hide the gesture from us
    for (const ev of ["pointerdown", "pointerup", "keydown", "keyup"]) {
      document.addEventListener(ev, retry, true);
      this.cleanups.push(() => document.removeEventListener(ev, retry, true));
    }
  }
  isLocked() { return document.pointerLockElement === this.el; }
  /** Request the lock now (call from a gesture handler when possible). Never throws. */
  acquire() {
    if (!this.enabled || this.isLocked()) return;
    this.calls++;
    try { void Promise.resolve(this.tgt.requestPointerLock()).catch(() => {}); } catch { /* needs a gesture; the next click/key retries */ }
  }
  /** A panel/modal/overlay opened: free the mouse. */
  release(_reason?: string) { if (this.enabled) this.tgt.exitPointerLock(); }
  /** Per frame: acquire on the want edge (still inside the closing gesture's activation window) and drive the hint. */
  tick() {
    if (!this.enabled) return;
    const w = this.want();
    if (w && !this.wasWanting && !this.isLocked()) this.acquire();
    this.wasWanting = w;
    this.onHint(w && !this.isLocked());
  }
  dispose() { this.cleanups.forEach((c) => c()); this.cleanups = []; }
}
