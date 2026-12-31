import { describe, expect, it } from 'vitest';
import { FABRIC_LEVEL, loudness, machineLoops, PEAK } from '../src/audio/machineSounds';
import { bars, compose, EIGHTH, LOOP_BAR, parseChord, SECTIONS } from '../src/audio/theme';
import { MACHINES } from '../src/sim/machines';

const RATE = 24000;

describe('música tema', () => {
  it('tem compassos completos e um acorde para cada compasso', () => {
    for (const s of SECTIONS) {
      const melody = bars(s.melody);
      expect(bars(s.chords)).toHaveLength(melody.length);
      for (const bar of melody) {
        const total = bar.split(/\s+/).reduce((sum, t) => sum + Number(t.split('*')[1] ?? 1), 0);
        expect(total, bar).toBe(8);
      }
      for (const bar of bars(s.chords)) bar.split('/').forEach(parseChord);
    }
  });

  it('passa de três minutos antes de repetir', () => {
    const song = compose();
    expect((song.bars - LOOP_BAR) * 8 * EIGHTH).toBeGreaterThan(180);
    expect(song.notes.every((n) => n.midi >= 28 && n.midi <= 100)).toBe(true);
  });
});

describe('sons dos equipamentos', () => {
  const all = MACHINES.map((m) => ({ id: m.id, ...machineLoops(m.id, RATE) }));

  it.each(all)('$id: volume contido e laço sem estalo', ({ mechanism, fabric }) => {
    for (const data of [mechanism, fabric]) {
      expect(data.every((s) => Math.abs(s) <= PEAK + 1e-6)).toBe(true);
      expect(loudness(data, RATE)).toBeGreaterThan(0.01);
      expect(loudness(data, RATE)).toBeLessThan(FABRIC_LEVEL * 1.25);
      // A emenda não pode saltar mais do que o próprio som já salta por dentro.
      let step = 0;
      for (let i = 1; i < data.length; i++) step = Math.max(step, Math.abs(data[i] - data[i - 1]));
      expect(Math.abs(data[0] - data[data.length - 1])).toBeLessThanOrEqual(step);
    }
  });

  it('cada equipamento tem um som diferente', () => {
    const prints = all.map((a) => `${a.mechanism.length}:${a.mechanism.slice(0, 400).join()}`);
    expect(new Set(prints).size).toBe(MACHINES.length);
  });
});
