import type { MachineId } from '../sim/machines';

/**
 * Sons dos equipamentos, sintetizados em laços sem emenda: tudo que passa do fim
 * do laço continua no começo. Cada equipamento tem duas camadas, o mecanismo e o
 * tecido, para o tecido só aparecer quando há costura de verdade.
 */
export interface MachineLoops { mechanism: Float32Array<ArrayBuffer>; fabric: Float32Array<ArrayBuffer> }

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Loop {
  readonly data: Float32Array<ArrayBuffer>;

  constructor(readonly seconds: number, private readonly rate: number, private readonly random: () => number) {
    this.data = new Float32Array(Math.round(seconds * rate));
  }

  /** Variação de até `amount` para cima ou para baixo: nenhuma batida sai igual à outra. */
  vary(amount: number): number {
    return 1 + (this.random() * 2 - 1) * amount;
  }

  private mix(at: number, samples: Float32Array, amp: number): void {
    const n = this.data.length;
    let peak = 1e-9;
    for (const s of samples) peak = Math.max(peak, Math.abs(s));
    const start = ((Math.round(at * this.rate) % n) + n) % n;
    for (let i = 0; i < samples.length; i++) this.data[(start + i) % n] += (samples[i] / peak) * amp;
  }

  /** Ruído filtrado de `from` até `to` Hz. Decai como batida ou, com `soft`, vai e volta como fricção. */
  private noise(at: number, length: number, from: number, to: number, q: number, amp: number, soft: boolean): void {
    const out = new Float32Array(Math.round(length * this.rate));
    let low = 0;
    let band = 0;
    for (let i = 0; i < out.length; i++) {
      const x = i / out.length;
      const f = 2 * Math.sin((Math.PI * Math.min(from * (to / from) ** x, this.rate / 7)) / this.rate);
      low += f * band;
      band += f * (this.random() * 2 - 1 - low - band / q);
      out[i] = band * (soft ? Math.sin(Math.PI * x) ** 2 : Math.min(1, i / (0.0015 * this.rate)) * Math.exp(-6 * x));
    }
    this.mix(at, out, amp);
  }

  /** Batida seca: clique, pano levando agulha, trava. */
  tap(at: number, length: number, freq: number, q: number, amp: number): void {
    this.noise(at, length, freq, freq, q, amp, false);
  }

  /** Fricção: lã correndo, linha puxada, lançadeira passando. */
  rub(at: number, length: number, from: number, to: number, amp: number, q = 1.2): void {
    this.noise(at, length, from, to, q, amp, true);
  }

  /** Peça que ressoa: madeira, ferro, bastidor. `slide` é a razão entre a altura final e a inicial. */
  ring(at: number, length: number, freqs: number[], amp: number, slide = 1): void {
    const out = new Float32Array(Math.round(length * this.rate));
    freqs.forEach((freq, k) => {
      let phase = 0;
      for (let i = 0; i < out.length; i++) {
        const x = i / out.length;
        phase += (2 * Math.PI * freq * slide ** x) / this.rate;
        out[i] += (Math.sin(phase) * Math.min(1, i / (0.002 * this.rate)) * Math.exp(-(6 + 2 * k) * x) * (1 - x)) / (1 + k);
      }
    });
    this.mix(at, out, amp);
  }

  /** Nota macia com começo e fim suaves, para motores de passo. */
  note(at: number, length: number, freq: number, amp: number): void {
    const out = new Float32Array(Math.round(length * this.rate));
    for (let i = 0; i < out.length; i++) {
      const p = (2 * Math.PI * freq * i) / this.rate;
      out[i] = (Math.sin(p) + Math.sin(2 * p) / 5 + Math.sin(3 * p) / 9) * Math.sin((Math.PI * i) / out.length) ** 0.6;
    }
    this.mix(at, out, amp);
  }

  /** Motor contínuo, com ciclos inteiros para o laço não estalar. */
  hum(freqs: number[], amp: number, wobble = 0, wobbleRate = 1): void {
    const n = this.data.length;
    const whole = (f: number) => Math.max(1, Math.round(f * this.seconds));
    const w = whole(wobbleRate);
    freqs.forEach((f, k) => {
      const cycles = whole(f);
      for (let i = 0; i < n; i++) {
        const x = (2 * Math.PI * i) / n;
        this.data[i] += (Math.sin(x * cycles) * amp * (1 + wobble * Math.sin(x * w))) / (1 + k);
      }
    });
  }

  /** Sopro contínuo: vento do motor, tecido deslizando sob a chapa. */
  air(freq: number, amp: number): void {
    const grain = 0.25;
    const count = Math.round(this.seconds / (grain / 2));
    for (let i = 0; i < count; i++) this.rub((i * this.seconds) / count, grain, freq, freq, amp * this.vary(0.2), 0.8);
  }

  each(count: number, fn: (at: number, index: number) => void): void {
    for (let i = 0; i < count; i++) fn((i * this.seconds) / count, i);
  }
}

interface Recipe { seconds: number; level: number; mechanism(l: Loop): void; fabric(l: Loop): void }

const RECIPES: Record<MachineId, Recipe> = {
  // Gancho de madeira batendo de leve e a lã felpuda passando pela laçada.
  croche: {
    seconds: 3.2,
    level: 0.85,
    mechanism: (l) => l.each(4, (t) => {
      l.ring(t + 0.02, 0.09, [820 * l.vary(0.06), 1510], 0.4);
      l.ring(t + 0.42 * l.vary(0.05), 0.07, [980 * l.vary(0.06), 1730], 0.26);
    }),
    fabric: (l) => l.each(4, (t) => {
      l.rub(t + 0.08, 0.3, 420, 900, 0.6);
      l.rub(t + 0.46, 0.26, 700, 1300 * l.vary(0.1), 0.45);
      l.ring(t + 0.7, 0.09, [170, 260], 0.3, 1.25);
    }),
  },
  // Duas agulhas se tocando, clique-claque, com o fio deslizando entre elas.
  trico: {
    seconds: 3,
    level: 0.85,
    mechanism: (l) => l.each(6, (t, i) => {
      l.ring(t, 0.08, [1480 * l.vary(0.03), 2350, 3100], 0.34);
      l.ring(t + 0.17 * l.vary(0.08), 0.1, [1120 * l.vary(0.03), 1890], 0.42);
      if (i % 3 === 2) l.ring(t + 0.29, 0.06, [1300, 2100], 0.2);
    }),
    fabric: (l) => l.each(6, (t) => {
      l.rub(t + 0.05, 0.2, 520, 1000, 0.5);
      l.rub(t + 0.25, 0.22, 900, 500, 0.6);
    }),
  },
  // Agulha furando o pano esticado no bastidor (tuc) e a linha comprida sendo puxada.
  pontocruz: {
    seconds: 3.6,
    level: 0.85,
    mechanism: (l) => l.each(4, (t, i) => {
      l.ring(t, 0.16, [i % 2 ? 235 : 275, 430, 690], 0.5, 0.85);
      l.tap(t, 0.02, 2200, 2, 0.16);
    }),
    fabric: (l) => l.each(4, (t, i) => {
      const [from, to] = i % 2 ? [1500, 2900] : [1200, 2400];
      l.rub(t + 0.12, 0.5 * l.vary(0.08), from, to, 0.42, 2.2);
      l.ring(t + 0.66, 0.08, [190, 320], 0.3);
    }),
  },
  // Lançadeira de um lado ao outro, batida de madeira e o pente apertando a trama.
  tear: {
    seconds: 4,
    level: 1.2,
    mechanism: (l) => l.each(4, (t, i) => {
      l.ring(t, 0.14, [i % 2 ? 330 : 370, 610, 980], 0.4);
      l.ring(t + 0.34, 0.12, [i % 2 ? 390 : 350, 720], 0.36);
      l.ring(t + 0.8, 0.16, [210, 265], 0.14, 1.15);
    }),
    fabric: (l) => l.each(4, (t, i) => {
      l.rub(t + 0.03, 0.32, i % 2 ? 600 : 1300, i % 2 ? 1300 : 600, 0.4);
      l.ring(t + 0.52, 0.2, [98, 152, 240], 0.75, 0.9);
      l.tap(t + 0.52, 0.09, 700, 0.8, 0.3);
      l.ring(t + 0.68, 0.16, [104, 160], 0.45, 0.9);
    }),
  },
  // Pedal de ferro no balanço, volante girando e a agulha antiga marcando tac-tac-tac.
  pedal: {
    seconds: 3,
    level: 0.95,
    mechanism: (l) => {
      l.hum([62, 124], 0.05, 0.6, 2);
      l.each(6, (t, i) => {
        l.ring(t, 0.16, [i % 2 ? 142 : 166, 290], 0.36, 0.92);
        l.rub(t + 0.1, 0.34, 380, 620, 0.12);
      });
      l.each(21, (t) => l.ring(t, 0.05, [1240 * l.vary(0.03), 2020, 2890], 0.2 * l.vary(0.2)));
    },
    fabric: (l) => l.each(21, (t) => {
      l.tap(t + 0.012, 0.055, 620 * l.vary(0.1), 1, 0.5 * l.vary(0.15));
      l.rub(t + 0.05, 0.09, 1100, 1500, 0.14);
    }),
  },
  // Cartões perfurados chacoalhando em cascata antes de cada passada.
  jacquard: {
    seconds: 3.2,
    level: 0.95,
    mechanism: (l) => l.each(4, (t) => {
      for (let k = 0; k < 9; k++) {
        l.ring(t + k * 0.024 * l.vary(0.12), 0.035, [(900 + ((k * 5) % 9) * 95) * l.vary(0.03), 2300], 0.2 * l.vary(0.3));
      }
      l.ring(t + 0.27, 0.15, [196, 340, 560], 0.42, 0.94);
      l.ring(t + 0.6, 0.1, [470, 760], 0.24);
    }),
    fabric: (l) => l.each(4, (t, i) => {
      l.rub(t + 0.24, 0.2, i % 2 ? 900 : 1700, i % 2 ? 1700 : 900, 0.36);
      l.ring(t + 0.46, 0.17, [118, 182, 270], 0.62, 0.9);
      l.rub(t + 0.52, 0.24, 1900, 1300, 0.18, 2);
    }),
  },
  // Motorzinho elétrico e o zigue-zague: a agulha cai ora à esquerda, ora à direita.
  domestica: {
    seconds: 2.4,
    level: 0.95,
    mechanism: (l) => {
      l.hum([118, 236, 354], 0.09, 0.12, 5);
      l.each(26, (t, i) => l.ring(t, 0.045, [(i % 2 ? 690 : 560) * l.vary(0.02), 1280], 0.24));
    },
    fabric: (l) => {
      l.air(850, 0.07);
      l.each(26, (t, i) => l.tap(t + 0.01, 0.045, (i % 2 ? 980 : 760) * l.vary(0.08), 1.1, 0.4 * l.vary(0.12)));
    },
  },
  // Motores de passo cantam enquanto o braço desenha o bordado, em notas que combinam com a música.
  bordadeira: {
    seconds: 3.2,
    level: 0.9,
    mechanism: (l) => {
      const scale = [294, 330, 392, 440, 587, 440, 392, 330];
      l.each(16, (t, i) => l.note(t, i % 4 === 3 ? 0.1 : 0.17, scale[(i * 3) % 8], 0.13));
      l.hum([98, 196], 0.045);
      l.each(44, (t) => l.ring(t, 0.03, [1050 * l.vary(0.02), 1900], 0.13));
    },
    fabric: (l) => l.each(44, (t, i) => {
      // Ponto cheio: rajadas densas com respiro quando o bastidor muda de lugar.
      if (i % 11 > 8) return;
      l.tap(t + 0.008, 0.04, 1250 * l.vary(0.1), 1.2, 0.36 * l.vary(0.1));
      l.rub(t, 0.07, 1800, 2300, 0.08);
    }),
  },
  // Laçadores em alta rotação e a faca aparando a beirada: tss-tss contínuo.
  overloque: {
    seconds: 2,
    level: 0.85,
    mechanism: (l) => {
      l.hum([152, 304, 456], 0.085, 0.1, 8);
      l.each(32, (t, i) => l.ring(t, 0.03, [(i % 2 ? 1330 : 1180) * l.vary(0.02), 2240], 0.17));
    },
    fabric: (l) => {
      l.air(1300, 0.08);
      l.each(16, (t) => {
        l.rub(t, 0.075, 2300, 3300, 0.3, 1.6);
        l.tap(t + 0.06, 0.03, 820 * l.vary(0.06), 1, 0.34);
      });
    },
  },
  // Servo grave e constante com a agulha pesada atravessando camadas de jeans.
  industrial: {
    seconds: 2,
    level: 1,
    mechanism: (l) => {
      l.hum([88, 176, 264], 0.15, 0.15, 6);
      l.each(36, (t) => l.ring(t, 0.03, [740 * l.vary(0.02), 1460], 0.16));
    },
    fabric: (l) => {
      l.air(480, 0.12);
      l.each(36, (t, i) => {
        l.ring(t + 0.006, 0.05, [132, 205], 0.36, 0.85);
        l.tap(t + 0.006, 0.04, 520 * l.vary(0.1), 0.9, (i % 6 ? 0.36 : 0.48) * l.vary(0.1));
      });
    },
  },
};

/**
 * Energia percebida. Os graves abaixo de 150 Hz pesam menos, como no ouvido e nos
 * alto-falantes de celular.
 */
export function loudness(data: Float32Array, rate: number): number {
  const k = Math.exp((-2 * Math.PI * 150) / rate);
  let low = 0;
  let sum = 0;
  for (const s of data) {
    low = s + (low - s) * k;
    sum += (s - low) ** 2;
  }
  return Math.sqrt(sum / data.length);
}

/** Abaixo da música: é um som que fica ligado a partida inteira. */
export const MECHANISM_LEVEL = 0.03;
export const FABRIC_LEVEL = 0.033;
/** Nenhuma batida isolada passa disso, por mais silencioso que seja o resto do laço. */
export const PEAK = 0.5;

function balance(data: Float32Array, rate: number, target: number): void {
  let peak = 0;
  for (const s of data) peak = Math.max(peak, Math.abs(s));
  const gain = Math.min(target / loudness(data, rate), PEAK / peak);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
}

export function machineLoops(id: MachineId, rate: number): MachineLoops {
  const recipe = RECIPES[id];
  const random = seeded(id.length * 977 + id.charCodeAt(0));
  const mechanism = new Loop(recipe.seconds, rate, random);
  const fabric = new Loop(recipe.seconds, rate, random);
  recipe.mechanism(mechanism);
  recipe.fabric(fabric);
  balance(mechanism.data, rate, MECHANISM_LEVEL * recipe.level);
  balance(fabric.data, rate, FABRIC_LEVEL * recipe.level);
  return { mechanism: mechanism.data, fabric: fabric.data };
}
