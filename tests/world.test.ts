import { describe, expect, it } from 'vitest';
import { CELL, CENTER, GRID, ARENA_R } from '../src/sim/config';
import { MACHINES } from '../src/sim/machines';
import { World, type Player } from '../src/sim/World';
import { STYLE_NAMES } from '../src/sim/bots';

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const industrial = MACHINES.find((m) => m.id === 'industrial')!;

function place(world: World, index: number, dx: number, dy: number, machine = industrial): Player {
  const p = world.players[index];
  p.machine = machine;
  world.spawn(p, { x: CENTER + dx * CELL + 12, y: CENTER + dy * CELL + 12 });
  return p;
}

/** Leva a máquina em linha reta até um ponto (relativo ao centro, em células). */
function go(world: World, p: Player, cx: number, cy: number): void {
  const tx = CENTER + cx * CELL + 12;
  const ty = CENTER + cy * CELL + 12;
  for (let i = 0; i < 5000 && p.alive && Math.hypot(tx - p.x, ty - p.y) > 6; i++) {
    p.dir = p.want = Math.atan2(ty - p.y, tx - p.x);
    world.step(1 / 60);
  }
}

const ownerAt = (w: World, cx: number, cy: number) => w.owner[(GRID / 2 + cy) * GRID + GRID / 2 + cx];

function countCells(w: World): number[] {
  const n = new Array(w.players.length + 1).fill(0);
  for (const id of w.owner) n[id]++;
  return n;
}

function quietWorld(players: number): World {
  const w = new World(seeded(1), players);
  for (const k of w.pickups) { k.alive = false; k.respawnAt = Infinity; }
  return w;
}

describe('território', () => {
  it('fechar um laço preenche o miolo', () => {
    const w = quietWorld(1);
    const p = place(w, 0, 0, 0);
    const before = p.cells;
    go(w, p, 20, 0);
    expect(p.outside).toBe(true);
    expect(ownerAt(w, 15, 0)).toBe(0);
    go(w, p, 20, 20);
    go(w, p, 0, 20);
    go(w, p, 0, 0);
    expect(p.outside).toBe(false);
    expect(ownerAt(w, 12, 12)).toBe(p.id);
    expect(ownerAt(w, 25, 12)).toBe(0);
    expect(p.cells).toBeGreaterThan(before + 300);
    expect(countCells(w)[p.id]).toBe(p.cells);
    expect(w.trail.every((t) => t === 0)).toBe(true);
  });

  it('fio grosso captura mais que fio fino no mesmo trajeto', () => {
    const run = (id: string) => {
      const w = quietWorld(1);
      const p = place(w, 0, 0, 0, { ...MACHINES.find((m) => m.id === id)!, start: 5 });
      go(w, p, 15, 0); go(w, p, 15, 15); go(w, p, 0, 15); go(w, p, 0, 0);
      return p.cells;
    };
    expect(run('croche')).toBeGreaterThan(run('industrial'));
  });

  it('cortar a linha elimina o dono e libera o tecido', () => {
    const w = quietWorld(2);
    const a = place(w, 0, 0, 0);
    const b = place(w, 1, 20, -20);
    go(w, a, 40, 0);
    go(w, b, 20, 5);
    expect(a.alive).toBe(false);
    expect(b.alive).toBe(true);
    expect(b.kills).toBe(1);
    expect(countCells(w)[a.id]).toBe(0);
    expect(Array.from(w.trail).includes(a.id)).toBe(false);
  });

  it('cruzar a própria linha não elimina', () => {
    const w = quietWorld(1);
    const a = place(w, 0, 0, 0);
    go(w, a, 20, 0); go(w, a, 20, 10); go(w, a, 12, 10); go(w, a, 12, -10);
    expect(a.alive).toBe(true);
  });

  it('o dedal aguenta um corte', () => {
    const w = quietWorld(2);
    const a = place(w, 0, 0, 0);
    const b = place(w, 1, 20, -20);
    a.shield = true;
    go(w, a, 30, 0);
    go(w, b, 20, 2);
    expect(a.alive).toBe(true);
    expect(a.shield).toBe(false);
  });

  it('cobrir todo o tecido de alguém elimina', () => {
    const w = quietWorld(2);
    const a = place(w, 0, 0, 0);
    const b = place(w, 1, 16, 16);
    b.machine = { ...b.machine, speed: 0 };
    go(w, a, 30, 0); go(w, a, 30, 30); go(w, a, 0, 30); go(w, a, 0, 0);
    expect(b.alive).toBe(false);
    expect(ownerAt(w, 16, 16)).toBe(a.id);
  });
});

describe('partida com bots', () => {
  it('divide os temperamentos em terços, inclusive depois das trocas', () => {
    const w = new World(seeded(3), 60);
    w.fillWithBots();
    const count = () => STYLE_NAMES.map((s) => w.players.filter((p) => p.brain?.style === s).length);
    expect(count()).toEqual([20, 20, 20]);
    for (const p of w.players.filter((p) => p.brain?.style === 'bobo').slice(0, 8)) w.spawnBot(p);
    expect(count()).toEqual([20, 20, 20]);
  });

  it('os bobos deixam linhas mais compridas que os espertos', () => {
    const w = new World(seeded(5));
    w.fillWithBots();
    const seen = { bobo: [0, 0], mediano: [0, 0], esperto: [0, 0] };
    for (let i = 0; i < 60 * 40; i++) {
      w.step(1 / 60);
      w.events = [];
      for (const p of w.players) {
        if (!p.alive && w.time > p.respawnAt) w.spawnBot(p);
        if (!p.outside) continue;
        const s = seen[p.brain!.style];
        s[0] += p.trailCells.length;
        s[1]++;
      }
    }
    expect(seen.bobo[0] / seen.bobo[1]).toBeGreaterThan((1.3 * seen.esperto[0]) / seen.esperto[1]);
  }, 60000);

  it('mantém contagens corretas e todos dentro do bastidor', () => {
    const w = new World(seeded(7));
    w.fillWithBots();
    let captures = 0;
    let deaths = 0;
    for (let i = 0; i < 60 * 60; i++) {
      w.step(1 / 60);
      for (const e of w.events) {
        if (e.type === 'capture') captures++;
        if (e.type === 'death') deaths++;
      }
      w.events = [];
      for (const p of w.players) if (!p.alive && w.time > p.respawnAt) w.spawnBot(p);
    }
    const n = countCells(w);
    for (const p of w.players) {
      expect(n[p.id]).toBe(p.cells);
      expect(Math.hypot(p.x - CENTER, p.y - CENTER)).toBeLessThan(ARENA_R);
    }
    expect(captures).toBeGreaterThan(5 * w.players.length);
    expect(deaths).toBeGreaterThan(3);
  }, 60000);
});
