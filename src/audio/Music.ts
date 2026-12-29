import { compose, EIGHTH, LOOP_BAR, type Note, type VoiceId } from './theme';

/** Volume e posição no estéreo de cada instrumento, e quanto dele vai para o eco. */
const MIX: Record<VoiceId, { gain: number; pan: number; echo: number }> = {
  lead: { gain: 0.15, pan: 0, echo: 0.3 },
  flute: { gain: 0.2, pan: 0.05, echo: 0.35 },
  box: { gain: 0.17, pan: 0.2, echo: 0.45 },
  harmony: { gain: 0.065, pan: -0.3, echo: 0.2 },
  pluck: { gain: 0.06, pan: 0.3, echo: 0.15 },
  pad: { gain: 0.032, pan: -0.15, echo: 0 },
  bass: { gain: 0.2, pan: 0, echo: 0 },
  kick: { gain: 0.24, pan: 0, echo: 0 },
  brush: { gain: 0.075, pan: -0.1, echo: 0 },
  tick: { gain: 0.045, pan: 0.25, echo: 0 },
};

/** Harmônicos de cada timbre, sempre com poucos agudos para não cansar. */
const TIMBRE: Partial<Record<VoiceId, number[]>> = {
  lead: [1, 0.5, 0.26, 0.06, 0.07, 0.05, 0.03],
  flute: [1, 0.16, 0.1, 0.02],
  box: [1, 0.05, 0.02, 0.22, 0, 0.05],
  harmony: [1, 0, 0.24, 0, 0.08],
  pluck: [1, 0.35, 0.2, 0.1, 0.05],
  pad: [1, 0.45, 0.28, 0.16, 0.1, 0.06],
  bass: [1, 0.42, 0.22, 0.1, 0.05],
};

/** Orquestra em miniatura: agenda notas em qualquer contexto de áudio, ao vivo ou offline. */
export class Band {
  private readonly buses = {} as Record<VoiceId, AudioNode>;
  private readonly waves = {} as Record<VoiceId, PeriodicWave>;
  private readonly noise: AudioBuffer;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode) {
    const echo = ctx.createDelay(1);
    echo.delayTime.value = EIGHTH * 1.5;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 2200;
    echo.connect(dull).connect(out);
    dull.connect(feedback).connect(echo);

    for (const id of Object.keys(MIX) as VoiceId[]) {
      const { gain, pan, echo: wet } = MIX[id];
      const bus = ctx.createGain();
      bus.gain.value = gain;
      const side = ctx.createStereoPanner();
      side.pan.value = pan;
      bus.connect(side).connect(out);
      if (wet) {
        const send = ctx.createGain();
        send.gain.value = wet;
        side.connect(send).connect(echo);
      }
      this.buses[id] = bus;
      const partials = TIMBRE[id];
      if (partials) this.waves[id] = ctx.createPeriodicWave(new Float32Array(partials.length + 1), new Float32Array([0, ...partials]));
    }
    this.noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  play(n: Note, t: number): void {
    const { ctx } = this;
    if (n.voice === 'tick' || n.voice === 'brush') return this.hit(n, t);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const g = env.gain;
    const len = n.len * EIGHTH;
    let end = t + len;
    if (n.voice === 'kick') {
      osc.frequency.setValueAtTime(125, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.09);
      g.setValueAtTime(n.vel, t);
      g.exponentialRampToValueAtTime(0.001, t + 0.16);
      end = t + 0.17;
    } else {
      osc.setPeriodicWave(this.waves[n.voice]);
      osc.frequency.value = 440 * 2 ** ((n.midi - 69) / 12);
      if (n.voice === 'box' || n.voice === 'pluck') {
        // Corda beliscada: soa e apaga sozinha.
        const ring = n.voice === 'box' ? Math.max(0.7, len * 1.4) : 0.16 + len * 0.6;
        g.setValueAtTime(0, t);
        g.linearRampToValueAtTime(n.vel, t + 0.004);
        g.exponentialRampToValueAtTime(0.001, t + ring);
        end = t + ring;
      } else {
        const attack = { pad: 0.16, flute: 0.035, harmony: 0.02 }[n.voice as string] ?? 0.01;
        const release = n.voice === 'pad' ? 0.3 : 0.07;
        const hold = n.voice === 'pad' ? n.vel : n.vel * 0.62;
        g.setValueAtTime(0, t);
        g.linearRampToValueAtTime(n.vel, t + attack);
        g.setTargetAtTime(hold, t + attack, 0.12);
        g.setTargetAtTime(0, Math.max(t + attack, end), release / 4);
        end = Math.max(t + attack, end) + release * 1.5;
        if (len > 0.55 && (n.voice === 'lead' || n.voice === 'flute')) this.vibrato(osc, t + 0.22, end);
      }
    }
    osc.connect(env).connect(this.buses[n.voice]);
    osc.start(t);
    osc.stop(end);
  }

  private vibrato(osc: OscillatorNode, from: number, end: number): void {
    const lfo = this.ctx.createOscillator();
    const depth = this.ctx.createGain();
    lfo.frequency.value = 5.2;
    depth.gain.setValueAtTime(0, from);
    depth.gain.linearRampToValueAtTime(9, from + 0.25);
    lfo.connect(depth).connect(osc.detune);
    lfo.start(from);
    lfo.stop(Math.max(from, end));
  }

  private hit(n: Note, t: number): void {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = n.voice === 'tick' ? 6200 : 1900;
    band.Q.value = n.voice === 'tick' ? 1.4 : 0.7;
    const length = n.voice === 'tick' ? 0.035 : 0.12;
    const env = ctx.createGain();
    env.gain.setValueAtTime(n.vel, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(band).connect(env).connect(this.buses[n.voice]);
    src.start(t, Math.random() * 0.3, length);
  }
}

/** Antecedência com que as notas são agendadas, em segundos. */
const AHEAD = 0.6;

/** Toca o tema em laço contínuo. */
export class Music {
  private readonly band: Band;
  private readonly song = compose();
  private readonly loopStart: number;
  private next = 0;
  /** Instante do contexto que corresponde à colcheia zero da volta atual. */
  private origin: number;

  constructor(private readonly ctx: AudioContext, out: AudioNode) {
    this.band = new Band(ctx, out);
    this.loopStart = this.song.notes.findIndex((n) => n.at >= LOOP_BAR * 8);
    this.origin = ctx.currentTime + 0.15;
    setInterval(() => this.schedule(), 120);
    this.schedule();
  }

  private schedule(): void {
    if (this.ctx.state !== 'running') return;
    const { notes, bars } = this.song;
    const now = this.ctx.currentTime;
    // Se o aparelho travou por um instante, a música espera em vez de despejar as notas atrasadas.
    const late = now - (this.origin + notes[this.next].at * EIGHTH);
    if (late > 0) this.origin += late + 0.05;
    while (this.origin + notes[this.next].at * EIGHTH < now + AHEAD) {
      const n = notes[this.next];
      this.band.play(n, this.origin + n.at * EIGHTH);
      if (++this.next === notes.length) {
        this.next = this.loopStart;
        this.origin += (bars - LOOP_BAR) * 8 * EIGHTH;
      }
    }
  }
}
