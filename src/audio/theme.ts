/**
 * "O ateliê sem fim": tema original do jogo, escrito como partitura em texto.
 * Cada compasso tem 8 colcheias. `d5*1.5` dura uma colcheia e meia; `-` é pausa.
 */
export const BPM = 126;
/** Duração de uma colcheia, em segundos. */
export const EIGHTH = 30 / BPM;
/** O laço volta para cá, depois da introdução. */
export const LOOP_BAR = 4;

export type VoiceId = 'lead' | 'flute' | 'box' | 'harmony' | 'pluck' | 'pad' | 'bass' | 'kick' | 'brush' | 'tick';

export interface Note {
  /** Início e duração, em colcheias. */
  at: number;
  len: number;
  midi: number;
  voice: VoiceId;
  vel: number;
}

type Style = 'intro' | 'polka' | 'bounce' | 'hero' | 'lullaby' | 'motor';

interface Section {
  melody: string;
  chords: string;
  voice: VoiceId;
  style: Style;
  /** Semitons somados à seção inteira. */
  shift?: number;
  harmony?: boolean;
  /** Dobra a melodia, baixinho, uma oitava acima na caixinha de música. */
  sparkle?: boolean;
}

const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function parseMidi(name: string): number {
  const m = /^([a-g])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error(`Nota inválida: ${name}`);
  return 12 * (Number(m[3]) + 1) + STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

/** Notas do acorde como classes de altura (0 a 11), com a fundamental primeiro. */
export function parseChord(name: string): number[] {
  const m = /^([A-G])([#b]?)(m7|maj7|m|7)?$/.exec(name);
  if (!m) throw new Error(`Acorde inválido: ${name}`);
  const root = STEPS[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const shape = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11] }[m[3] ?? '']!;
  return shape.map((s) => (root + s + 12) % 12);
}

// Tema A: o pedal da máquina, em ré menor.
const A1 = `
  d5*1.5 a4*.5 d5 f5 e5*2 d5 a4 | e5*1.5 c5*.5 e5 g5 f5*2 e5 c5 |
  d5 f5 bb5*2 a5 g5 f5 g5 | a5*3 e5 c#5*2 a4*2 |
  d5*1.5 a4*.5 d5 f5 e5*2 d5 a4 | f5*1.5 c5*.5 f5 a5 g5*2 f5 c5 |
  bb5 a5 g5 d5 e5 g5 e5 c#5 | d5*3 a4 d5*2 -*2`;
const A1C = 'Dm | C | Bb | A7 | Dm | F | Gm/A7 | Dm';
const A2 = `
  d5*1.5 a4*.5 d5 f5 a5*2 f5 d5 | e5*1.5 c5*.5 e5 g5 c6*2 g5 e5 |
  bb5 a5 bb5 d6 c6 bb5 a5 g5 | a5*1.5 g5*.5 f5 e5 c#5*2 e5*2 |
  f5*1.5 d5*.5 f5 a5 g5*2 f5 d5 | c5*1.5 f5*.5 a5 c6 a5*2 g5 f5 |
  g5 bb5 a5 g5 a5 g5 e5 c#5 | d5*4 d5 -*3`;
const A2C = 'Dm | C | Bb | A7 | Dm | F | Gm/A7 | Dm';

// Tema B: saltitante e sincopado, em fá maior.
const B1 = `
  c5 f5 - a5 - g5 f5 a5 | - f5 d5*2 - d5 e5 f5 |
  g5 d5 - g5 - a5 g5 f5 | e5*2 c5 g4*2 - c5 e5 |
  c5 f5 - a5 - c6 a5 f5 | - g5 e5*2 - c#5 e5 g5 |
  f5 d5 bb5 a5 g5 e5 c5 e5 | f5*2 c5 a4 f4*2 -*2`;
const B1C = 'F | Dm | Gm | C | F | A7 | Bb/C7 | F';

// Tema C: a aventura pelo bastidor, em ré maior.
const C1 = `
  a4*2 d5*3 e5 f#5 g5 | e5*4 c5*2 g5*2 |
  b5*3 a5 g5 f#5 g5*2 | a5*6 f#5*2 |
  b5*3 c#6 d6*2 b5*2 | b5*3 a5 g5*2 d5*2 |
  e5*2 g5*2 f#5*2 e5*2 | d5*6 -*2`;
const C1C = 'D | C | G | D | Bm | G | Em/A7 | D';
const C2 = `
  a4*2 d5*3 e5 f#5 a5 | g5*4 e5*2 c5*2 |
  d5*3 f5 bb5*2 a5*2 | c6*4 a5*2 f5*2 |
  bb5*3 a5 g5*2 d5*2 | f5*2 bb5*2 g5*2 c6*2 |
  a5*3 b5 c#6*2 e5*2 | a5*6 -*2`;
const C2C = 'D | C | Bb | F | Gm | Bb/C | A | A7';

// Tema D: caixinha de música, com o ateliê quase dormindo.
const D1 = `
  f5*3 d5 bb4*2 d5*2 | c5*6 a4*2 |
  d5*3 bb4 g4*2 bb4*2 | a4*6 -*2 |
  g4*2 bb4*2 eb5*3 d5 | d5*2 f5*2 bb5*4 |
  a5*2 g5*2 e5*2 g5*2 | f5*4 e5*4`;
const D1C = 'Bbmaj7 | F | Gm7 | Dm | Eb | Bb | Gm/C7 | F/A7';

// Tema E: o motor acelera e a melodia passa para o grave.
const E1 = `
  d4*3 f4 a4*2 d5*2 | c5*3 a4 f4*2 a4*2 |
  d4*3 f4 bb4*2 d5*2 | c5*2 bb4*2 a4*2 f4*2 |
  g4*3 bb4 d5*2 g5*2 | f5*3 d5 bb4*2 g4*2 |
  a4*2 c#5*2 e5*2 g5*2 | a5*4 g5 f5 e5 c#5`;
const E1C = 'Dm | Dm | Bb | Bb | Gm | Gm | A7 | A7';

const INTRO = '-*8 | -*8 | -*4 a4 d5 e5 f5 | e5*2 c#5*2 a4*2 -*2';
const TURN = 'd5*2 a4*2 f4*2 a4*2 | bb4*2 d5*2 f5*2 d5*2 | g5*2 f5*2 e5*2 d5*2 | c#5*3 e5 a4*2 -*2';

export const SECTIONS: readonly Section[] = [
  { melody: INTRO, chords: 'Dm | Bb | Gm | A7', voice: 'box', style: 'intro' },
  { melody: A1, chords: A1C, voice: 'lead', style: 'polka' },
  { melody: A2, chords: A2C, voice: 'lead', style: 'polka', harmony: true },
  { melody: B1, chords: B1C, voice: 'lead', style: 'bounce' },
  { melody: A2, chords: A2C, voice: 'flute', style: 'polka', sparkle: true },
  { melody: C1, chords: C1C, voice: 'flute', style: 'hero', harmony: true },
  { melody: C2, chords: C2C, voice: 'lead', style: 'hero', harmony: true },
  { melody: D1, chords: D1C, voice: 'box', style: 'lullaby' },
  { melody: B1, chords: B1C, voice: 'flute', style: 'bounce', sparkle: true },
  { melody: E1, chords: E1C, voice: 'lead', style: 'motor' },
  { melody: A1, chords: A1C, voice: 'lead', style: 'polka', shift: 2, harmony: true },
  { melody: C1, chords: C1C, voice: 'flute', style: 'hero', harmony: true, sparkle: true },
  { melody: A2, chords: A2C, voice: 'lead', style: 'polka', harmony: true, sparkle: true },
  { melody: TURN, chords: 'Dm | Bb | Gm | A7', voice: 'box', style: 'intro' },
];

export const bars = (text: string): string[] => text.split('|').map((b) => b.trim()).filter(Boolean);

/** Oitava em que a nota cai entre `low` e `low + 11`. */
const within = (pitch: number, low: number) => low + ((((pitch - low) % 12) + 12) % 12);

function accompany(out: Note[], style: Style, at: number, chordAt: (eighth: number) => number[], last: boolean): void {
  const add = (voice: VoiceId, x: number, len: number, midi: number, vel: number) =>
    out.push({ at: at + x, len, midi, voice, vel });
  const bass = (x: number, len: number, degree = 0, vel = 1) => {
    const c = chordAt(x);
    const root = within(c[0], 36);
    add('bass', x, len, degree ? root + ((c[degree] - c[0] + 12) % 12) : root, vel);
  };
  const strum = (voice: VoiceId, x: number, len: number, vel: number) => {
    for (const p of chordAt(x).slice(-3)) add(voice, x, len, within(p, 55), vel);
  };
  const arp = (voice: VoiceId, x: number, step: number, len: number, low: number, vel: number) => {
    const c = chordAt(x);
    const notes = [...c.slice(0, 3).map((p) => within(p, low)), within(c[0], low + 12)].sort((a, b) => a - b);
    add(voice, x, len, notes[[0, 1, 2, 3, 2, 1][step % 6]], vel);
  };
  const drum = (voice: VoiceId, xs: number[], vel: number) => xs.forEach((x) => add(voice, x, 0.5, 60, vel));

  switch (style) {
    case 'intro':
      bass(0, 3.5);
      bass(4, 3.5, 2, 0.8);
      for (let x = 0; x < 8; x++) arp('pluck', x, x, 0.8, 57, 0.8);
      drum('tick', [0, 2, 4, 6], 0.6);
      break;
    case 'polka':
      [0, 2, 4, 6].forEach((x, i) => bass(x, 1.3, i % 2 ? 2 : 0, i ? 0.8 : 1));
      [1, 3, 5, 7].forEach((x) => strum('pluck', x, 0.55, 0.6));
      drum('kick', [0, 4], 0.8);
      drum('brush', [2, 6], 0.6);
      drum('tick', [1, 3, 5, 6.5, 7], 0.6);
      break;
    case 'bounce':
      bass(0, 1.2);
      bass(3, 0.8, 0, 0.75);
      bass(4, 1.2, 2);
      bass(6, 0.8, 1, 0.8);
      bass(7, 0.7, 2, 0.7);
      [1.5, 2.5, 5, 6].forEach((x) => strum('pluck', x, 0.5, 0.6));
      drum('kick', [0, 3, 4], 0.75);
      drum('brush', [2, 6], 0.7);
      drum('tick', [0, 1, 2, 3, 4, 5, 6, 7], 0.5);
      break;
    case 'hero':
      bass(0, 2.6);
      bass(3, 0.9, 0, 0.75);
      bass(4, 1.8, 2, 0.9);
      bass(6, 1.8, 0, 0.8);
      strum('pad', 0, 4.1, 1);
      strum('pad', 4, 4.1, 1);
      for (let x = 0; x < 8; x++) arp('pluck', x, x, 0.7, 60, 0.45);
      drum('kick', [0, 3, 4], 0.8);
      drum('brush', last ? [2, 5, 6, 6.5, 7, 7.5] : [2, 6, 7], 0.55);
      break;
    case 'lullaby':
      bass(0, 3.8, 0, 0.7);
      bass(4, 3.8, 2, 0.55);
      strum('pad', 0, 4.1, 0.9);
      strum('pad', 4, 4.1, 0.9);
      for (let x = 0; x < 8; x += 2) arp('box', x + 1, x / 2, 1.5, 60, 0.3);
      drum('tick', [0, 4], 0.4);
      break;
    case 'motor':
      for (let x = 0; x < 8; x++) bass(x, 0.7, x === 7 ? 2 : 0, x % 2 ? 0.55 : 0.85);
      for (let i = 0; i < 16; i++) arp('pluck', i / 2, i, 0.4, 67, i % 4 ? 0.34 : 0.5);
      strum('pad', 0, 4.1, 0.6);
      strum('pad', 4, 4.1, 0.6);
      drum('kick', [0, 2, 4, 6], 0.65);
      drum('tick', [0.5, 1, 1.5, 2.5, 3, 3.5, 4.5, 5, 5.5, 6.5, 7, 7.5], 0.4);
      if (last) drum('brush', [4, 5, 6, 6.5, 7, 7.5], 0.6);
      break;
  }
}

/** Desenrola a partitura inteira em notas, já em ordem de tempo. */
export function compose(): { notes: Note[]; bars: number } {
  const notes: Note[] = [];
  let bar = 0;
  for (const s of SECTIONS) {
    const shift = s.shift ?? 0;
    const melody = bars(s.melody);
    const chords = bars(s.chords).map((b) => b.split('/').map((c) => parseChord(c).map((p) => (p + shift) % 12)));
    melody.forEach((text, i) => {
      const at = (bar + i) * 8;
      const chordAt = (x: number) => chords[i][Math.floor((x / 8) * chords[i].length)];
      accompany(notes, s.style, at, chordAt, i === melody.length - 1);
      let x = 0;
      for (const token of text.split(/\s+/)) {
        const [name, len = '1'] = token.split('*');
        const beats = Number(len);
        if (name !== '-') {
          const midi = parseMidi(name) + shift;
          // Acentos leves nos tempos fortes deixam a melodia menos mecânica.
          const vel = x % 4 === 0 ? 1 : x % 2 === 0 ? 0.9 : 0.82;
          notes.push({ at: at + x, len: beats * 0.92, midi, voice: s.voice, vel });
          if (s.sparkle && beats >= 1) notes.push({ at: at + x, len: beats, midi: midi + 12, voice: 'box', vel: 0.22 });
          if (s.harmony && beats >= 1) {
            const below = Math.max(...chordAt(x).map((p) => within(p, midi - 14)));
            notes.push({ at: at + x, len: beats * 0.88, midi: below, voice: 'harmony', vel: vel * 0.8 });
          }
        }
        x += beats;
      }
    });
    bar += melody.length;
  }
  notes.sort((a, b) => a.at - b.at);
  return { notes, bars: bar };
}
