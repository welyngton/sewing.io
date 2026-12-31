import { describe, expect, it } from 'vitest';
import { CELL, CENTER, GRID } from '../src/sim/config';
import { THREADS } from '../src/sim/machines';
import { World } from '../src/sim/World';
import { cellColor, revealed, revealRadius } from '../src/ui/Minimap';

const view = { w: 1400, h: 700 };
const radius = revealRadius(view);

function scene() {
  const world = new World(() => 0.5, 4);
  const [me, near, far, dead] = world.players;
  world.spawn(me, { x: CENTER, y: CENTER });
  world.spawn(near, { x: CENTER + radius - 10, y: CENTER });
  world.spawn(far, { x: CENTER, y: CENTER + radius + 10 });
  world.spawn(dead, { x: CENTER - 600, y: CENTER });
  world.kill(dead, null, 'covered');
  return { world, me, near, far };
}

describe('mapa com névoa', () => {
  it('alcança além da borda da tela, igual com o aparelho em pé ou deitado', () => {
    expect(radius).toBeGreaterThan(Math.hypot(view.w, view.h) / 2);
    expect(revealRadius({ w: view.h, h: view.w })).toBe(radius);
  });

  it('mostra só competidores vivos dentro do raio', () => {
    const { world, me, near } = scene();
    expect(revealed(world, me, radius)).toEqual([near]);
  });

  it('esconde na névoa o tecido dos outros, mas não o próprio', () => {
    const { world, me, far } = scene();
    const at = (p: { x: number; y: number }, clear: boolean) => cellColor(world, me, Math.floor(p.x / CELL), Math.floor(p.y / CELL), clear);
    far.thread = 3;
    expect(at(far, true)).toBe(THREADS[3].base);
    expect(at(far, false)).toBe(cellColor(world, me, GRID / 2, 100, false));
    expect(at(me, false)).toBe(THREADS[me.thread].base);
    expect(cellColor(world, me, -1, 0, true)).toBeNull();
  });
});
