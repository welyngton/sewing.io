import type { MachineId } from '../sim/machines';
import { machineLoops } from './machineSounds';
import { Music } from './Music';

/** Volumes de 0 a 1, como nos controles da tela. */
export interface Volumes { music: number; effects: number }

/** O ouvido percebe volume em curva: ao quadrado, o meio do controle soa como metade. */
const curve = (v: number) => v * v;

interface MachineBuffers { mechanism: AudioBuffer; fabric: AudioBuffer }

/** Um equipamento ligado: mecanismo e tecido tocando em laço, em sincronia. */
class RunningMachine {
  private readonly parts: { src: AudioBufferSourceNode; gain: GainNode; now: number }[];
  private rate = 1;

  constructor(private readonly ctx: AudioContext, readonly id: MachineId, buffers: MachineBuffers, out: AudioNode) {
    const offset = Math.random() * buffers.mechanism.duration;
    this.parts = [buffers.mechanism, buffers.fabric].map((buffer) => {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain).connect(out);
      src.start(ctx.currentTime, offset);
      return { src, gain, now: 0 };
    });
  }

  set(mechanism: number, fabric: number, rate: number): void {
    const t = this.ctx.currentTime;
    [mechanism, fabric].forEach((v, i) => {
      const p = this.parts[i];
      if (p.now === v) return;
      p.now = v;
      p.gain.gain.setTargetAtTime(v, t, 0.07);
    });
    if (rate !== this.rate) {
      this.rate = rate;
      for (const p of this.parts) p.src.playbackRate.setTargetAtTime(rate, t, 0.12);
    }
  }

  stop(): void {
    this.set(0, 0, this.rate);
    for (const p of this.parts) p.src.stop(this.ctx.currentTime + 0.5);
  }
}

/** Todo o áudio do jogo, sintetizado na hora: nenhum arquivo para baixar. */
export class Sound {
  private ctx: AudioContext | null = null;
  private music!: GainNode;
  private effects!: GainNode;
  private machines!: AudioNode;
  private noise!: AudioBuffer;
  private readonly buffers = new Map<MachineId, MachineBuffers>();
  private running: RunningMachine | null = null;
  private sample: RunningMachine | null = null;
  private sampleTimer = 0;
  private muted = false;
  private volumes: Volumes = { music: 0.7, effects: 0.7 };

  constructor() {
    // Navegadores só liberam áudio depois de um toque, clique ou tecla.
    for (const type of ['pointerup', 'click', 'keydown']) {
      window.addEventListener(type, () => this.unlock(), { capture: true });
    }
    document.addEventListener('visibilitychange', () => this.refresh());
  }

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.build();
    }
    this.refresh();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.refresh();
    else if (navigator.userActivation?.hasBeenActive ?? true) this.unlock();
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(curve(v.music), t, 0.03);
    this.effects.gain.setTargetAtTime(curve(v.effects), t, 0.03);
  }

  /** Sem som ou fora da tela, o áudio inteiro dorme e não gasta bateria. */
  private refresh(): void {
    const { ctx } = this;
    if (!ctx) return;
    if (this.muted || document.hidden) void ctx.suspend().catch(() => {});
    else if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  }

  private build(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -14;
    master.ratio.value = 6;
    master.connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = curve(this.volumes.music);
    this.music.connect(master);
    this.effects = ctx.createGain();
    this.effects.gain.value = curve(this.volumes.effects);
    this.effects.connect(master);
    // Tira o brilho metálico que cansa em partidas longas.
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 4800;
    soft.Q.value = 0.5;
    soft.connect(this.effects);
    this.machines = soft;

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    new Music(ctx, this.music);
  }

  private start(ctx: AudioContext, id: MachineId): RunningMachine {
    let buffers = this.buffers.get(id);
    if (!buffers) {
      const loops = machineLoops(id, ctx.sampleRate);
      const wrap = (data: Float32Array<ArrayBuffer>) => {
        const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
        b.copyToChannel(data, 0);
        return b;
      };
      buffers = { mechanism: wrap(loops.mechanism), fabric: wrap(loops.fabric) };
      this.buffers.set(id, buffers);
    }
    return new RunningMachine(ctx, id, buffers, this.machines);
  }

  /**
   * Chamado a cada quadro com o equipamento do jogador, ou `null` se ele está parado.
   * Dentro do próprio tecido só o mecanismo trabalha, baixinho; fora dele, a costura aparece.
   */
  drive(id: MachineId | null, sewing = false, boost = 1): void {
    const { ctx } = this;
    if (!ctx) return;
    if (this.running && this.running.id !== id) {
      this.running.stop();
      this.running = null;
    }
    if (!id) return;
    if (!this.running) {
      this.endSample();
      this.running = this.start(ctx, id);
    }
    this.running.set(sewing ? 1 : 0.5, sewing ? 1 : 0.15, boost);
  }

  /** Amostra curta para ouvir o equipamento no menu. */
  preview(id: MachineId): void {
    this.unlock();
    this.endSample();
    if (!this.ctx || this.muted) return;
    this.sample = this.start(this.ctx, id);
    this.sample.set(1, 1, 1);
    this.sampleTimer = window.setTimeout(() => this.endSample(), 2600);
  }

  private endSample(): void {
    clearTimeout(this.sampleTimer);
    this.sample?.stop();
    this.sample = null;
  }

  private get awake(): AudioContext | null {
    return this.muted || this.ctx?.state !== 'running' ? null : this.ctx;
  }

  private tone(freq: number, at: number, length: number, volume: number): void {
    const ctx = this.awake;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0005, t + length);
    osc.connect(gain).connect(this.effects);
    osc.start(t);
    osc.stop(t + length);
  }

  private swish(from: number, to: number, at: number, length: number, volume: number): void {
    const ctx = this.awake;
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.3;
    band.frequency.setValueAtTime(from, t);
    band.frequency.exponentialRampToValueAtTime(to, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + length * 0.25);
    gain.gain.linearRampToValueAtTime(0, t + length);
    src.connect(band).connect(gain).connect(this.effects);
    src.start(t, Math.random() * 0.4, length);
  }

  /** Tecido se assentando e um arpejo curto, maior quanto maior a área. */
  capture(cells: number): void {
    const notes = Math.min(6, 2 + Math.floor(Math.log2(1 + cells / 25)));
    // Notas comuns aos tons da música, para nunca desafinar com ela.
    const scale = [587, 880, 1175, 1319, 1760, 2349];
    this.swish(500, 1600, 0, 0.3, 0.22);
    for (let i = 0; i < notes; i++) this.tone(scale[i], i * 0.065, 0.3, 0.13 - i * 0.012);
  }

  /** Duas lâminas de tesoura se fechando. */
  snip(): void {
    this.swish(2200, 4200, 0, 0.07, 0.3);
    this.swish(3000, 5000, 0.09, 0.06, 0.34);
    this.tone(1900, 0.13, 0.05, 0.05);
  }

  lose(): void {
    this.snip();
    [587, 440, 349, 294].forEach((f, i) => this.tone(f, 0.16 + i * 0.14, 0.38, 0.14));
  }

  pickup(): void {
    this.tone(880, 0, 0.14, 0.13);
    this.tone(1319, 0.08, 0.26, 0.12);
  }
}
