/**
 * Direção por toque (arrastar em qualquer lugar), mouse (seguir o cursor) ou teclado.
 * A última entrada usada manda.
 */
export class Controls {
  private keys = new Set<string>();
  private pointer: { x: number; y: number } | null = null;
  private touchId: number | null = null;
  private originX = 0;
  private originY = 0;
  private angle: number | null = null;
  private mode: 'none' | 'mouse' | 'touch' | 'keys' = 'none';
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;

  constructor(private readonly surface: HTMLElement) {
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.knob = document.createElement('div');
    this.stick.append(this.knob);
    surface.after(this.stick);

    surface.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.moved(e));
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => this.up(e));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (!KEYS[e.code] || e.target instanceof HTMLInputElement) return;
      this.keys.add(e.code);
      this.mode = 'keys';
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  reset(): void {
    this.keys.clear();
    this.angle = null;
    this.mode = 'none';
    this.release();
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      this.mode = 'mouse';
      this.pointer = { x: e.clientX, y: e.clientY };
      return;
    }
    if (this.touchId !== null) return;
    e.preventDefault();
    this.mode = 'touch';
    this.touchId = e.pointerId;
    this.originX = e.clientX;
    this.originY = e.clientY;
    this.stick.classList.add('on');
    this.drawStick(e.clientX, e.clientY);
  }

  private moved(e: PointerEvent): void {
    if (e.pointerType === 'mouse') {
      if (this.mode === 'keys' && Math.abs(e.movementX) + Math.abs(e.movementY) < 3) return;
      this.mode = 'mouse';
      this.pointer = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.pointerId !== this.touchId) return;
    let dx = e.clientX - this.originX;
    let dy = e.clientY - this.originY;
    const d = Math.hypot(dx, dy);
    if (d < 8) return;
    this.angle = Math.atan2(dy, dx);
    // A base acompanha o dedo, para mudar de direção sem voltar ao ponto inicial.
    const reach = 48;
    if (d > reach) {
      this.originX = e.clientX - (dx / d) * reach;
      this.originY = e.clientY - (dy / d) * reach;
      dx = (dx / d) * reach;
      dy = (dy / d) * reach;
    }
    this.drawStick(this.originX + dx, this.originY + dy);
  }

  private up(e: PointerEvent): void {
    if (e.pointerId === this.touchId) this.release();
  }

  private release(): void {
    this.touchId = null;
    this.stick.classList.remove('on');
  }

  private drawStick(x: number, y: number): void {
    this.stick.style.transform = `translate(${this.originX}px, ${this.originY}px)`;
    this.knob.style.transform = `translate(${x - this.originX}px, ${y - this.originY}px)`;
  }

  /** Ângulo desejado, ou null para seguir em frente. */
  direction(current: number): number | null {
    if (this.mode === 'keys') {
      let x = 0;
      let y = 0;
      for (const k of this.keys) {
        x += KEYS[k][0];
        y += KEYS[k][1];
      }
      return x || y ? Math.atan2(y, x) : null;
    }
    if (this.mode === 'mouse' && this.pointer) {
      const box = this.surface.getBoundingClientRect();
      const dx = this.pointer.x - box.left - box.width / 2;
      const dy = this.pointer.y - box.top - box.height / 2;
      return Math.hypot(dx, dy) < 14 ? current : Math.atan2(dy, dx);
    }
    return this.mode === 'touch' ? this.angle : null;
  }
}

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};
