// Keyboard + mouse state. Keys are tracked by KeyboardEvent.code so layouts don't matter.
const BLOCK = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  constructor(el) {
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.wheel = 0;
    this.mouse = { x: 0, y: 0, down: false };
    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (BLOCK.has(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.released.add(e.code); });
    addEventListener('blur', () => { this.down.clear(); });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    el.addEventListener('pointermove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; });
  }
  // a quick tap (down and up between two frames) still counts as held for that one frame
  is(...codes) { return codes.some(c => this.down.has(c) || this.pressed.has(c)); }
  hit(...codes) { return codes.some(c => this.pressed.has(c)); }
  up(...codes) { return codes.some(c => this.released.has(c)); }
  consume(...codes) { for (const c of codes) this.pressed.delete(c); }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  endFrame() { this.pressed.clear(); this.released.clear(); }
}
