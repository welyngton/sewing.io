/** Efeitos sonoros sintetizados na hora: nenhum arquivo para baixar. */
export class Sound {
  muted: boolean;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private nextTick = 0;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Navegadores só liberam áudio depois de um toque ou clique. */
  unlock(): void {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.35;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, at: number, length: number, volume: number, type: OscillatorType, slide = 1): void {
    if (this.muted || !this.ctx || !this.out) return;
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(this.out);
    osc.start(t);
    osc.stop(t + length);
  }

  /** Batida da agulha, no ritmo da velocidade da máquina. */
  sewing(now: number, speed: number): void {
    if (now < this.nextTick) return;
    this.nextTick = now + 19 / speed;
    this.tone(150 + Math.random() * 30, 0, 0.035, 0.1, 'triangle', 0.6);
  }

  capture(cells: number): void {
    const notes = Math.min(6, 2 + Math.floor(Math.log2(1 + cells / 25)));
    const scale = [523, 659, 784, 988, 1175, 1319];
    for (let i = 0; i < notes; i++) this.tone(scale[i], i * 0.06, 0.22, 0.28, 'triangle');
  }

  snip(): void {
    this.tone(2600, 0, 0.05, 0.22, 'square', 0.5);
    this.tone(3100, 0.07, 0.05, 0.22, 'square', 0.4);
  }

  lose(): void {
    this.snip();
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.12 + i * 0.13, 0.3, 0.3, 'triangle'));
  }

  pickup(): void {
    this.tone(880, 0, 0.1, 0.25, 'sine');
    this.tone(1320, 0.08, 0.18, 0.25, 'sine');
  }
}
