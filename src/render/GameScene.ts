import Phaser from 'phaser';
import type { Sound } from '../audio/Sound';
import type { Controls } from '../controls';
import { THREADS, type Machine } from '../sim/machines';
import type { Online } from '../net/Online';
import { ARENA_CELLS, World, type Player, type WorldEvent } from '../sim/World';
import { drawMachine, drawPickup, ART, NEEDLE } from './machineArt';
import { MAX_VIEW, Territory } from './Territory';

export interface MatchResult {
  cells: number;
  kills: number;
  seconds: number;
  rank: number;
  by: string | null;
  covered: boolean;
}

export interface GameHooks {
  onDeath(result: MatchResult): void;
  onFrame(world: World, focus: Player, human: Player | null, view: { w: number; h: number }): void;
}

interface Body {
  root: Phaser.GameObjects.Container;
  shadow: Phaser.GameObjects.Ellipse;
  image: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  shield: Phaser.GameObjects.Arc;
  look: string;
  facing: number;
}

/** Tamanho das máquinas no mundo. */
const SIZE = 104;
const YARN_WIDTH = [6, 7.5, 9.5, 12, 14, 16];

export function formatShare(cells: number): string {
  const share = (cells / ARENA_CELLS) * 100;
  return `${share.toFixed(share < 10 ? 2 : 1).replace('.', ',')}%`;
}

export class GameScene extends Phaser.Scene {
  /** Mapa em exibição: o local ou a cópia da sala online. */
  world = new World();
  private readonly local = this.world;
  private online: Online | null = null;
  human: Player | null = null;
  frozen = false;
  private territory!: Territory;
  private threads!: Phaser.GameObjects.Graphics;
  private bodies: Body[] = [];
  private pickupImages: Phaser.GameObjects.Image[] = [];
  private focus!: Player;
  private camX = 0;
  private camY = 0;
  private zoomNow = 0;
  private startedAt = 0;

  constructor(
    private readonly controls: Controls,
    private readonly sound_: Sound,
    private readonly hooks: GameHooks,
  ) {
    super('game');
  }

  create(): void {
    this.world.fillWithBots();
    // Adianta a partida para o mapa já aparecer em uso.
    for (let i = 0; i < 60 * 14; i++) this.world.step(1 / 60);
    this.world.events = [];

    for (const kind of ['oleo', 'dedal', 'bobina'] as const) this.textures.addCanvas(`pickup-${kind}`, drawPickup(kind));
    this.territory = new Territory(this, this.world);
    this.threads = this.add.graphics().setDepth(2);
    this.pickupImages = this.world.pickups.map((k) =>
      this.add.image(k.x, k.y, `pickup-${k.kind}`).setDisplaySize(50, 50).setDepth(1),
    );
    this.bodies = this.world.players.map(() => this.makeBody());
    this.focus = this.liveliest();
    this.camX = this.focus.x;
    this.camY = this.focus.y;
  }

  private makeBody(): Body {
    const shadow = this.add.ellipse(0, 4, SIZE * 0.7, SIZE * 0.2, 0x1c1430, 0.28);
    const image = this.add.image(0, 0, '__DEFAULT');
    const shield = this.add.circle(0, 0, SIZE * 0.56).setStrokeStyle(5, 0x5fb1dc, 0.9).setFillStyle(0x5fb1dc, 0.14);
    const label = this.add
      .text(0, 0, '', {
        fontFamily: '"Figtree Variable", system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: '700',
        color: '#fff8e8',
        stroke: '#2a2233',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5, 0);
    const root = this.add.container(0, 0, [shadow, shield, image, label]).setDepth(5);
    return { root, shadow, image, label, shield, look: '', facing: 1 };
  }

  /** Mostra uma sala online, em que a vaga da pessoa já está no mapa. */
  playOnline(online: Online): void {
    this.leave();
    this.online = online;
    // A conexão voltou: a partida é a mesma, só a cópia do mapa é nova.
    online.onOpen = () => {
      this.show(online.world);
      this.human = this.focus = online.me;
    };
    online.onSpawn = () => this.begin(online.me);
    online.onOpen();
    this.begin(online.me);
  }

  private show(world: World): void {
    this.world = this.territory.world = world;
    for (const b of this.bodies) b.root.setVisible(false);
    this.pickupImages.forEach((img, i) => img.setTexture(`pickup-${world.pickups[i].kind}`));
  }

  play(name: string, machine: Machine, thread: number): void {
    if (this.online) this.leave();
    const p = this.human ?? this.world.weakestBot()!;
    if (p.alive) this.world.kill(p, null, 'covered');
    p.brain = null;
    p.human = true;
    p.name = name;
    p.machine = machine;
    p.thread = thread;
    this.world.spawn(p);
    p.waiting = true;
    this.world.events = [];
    // Só o jogador usa a cor que escolheu.
    for (const o of this.world.players) {
      if (o !== p && o.thread === thread) o.thread = (thread + 1 + (o.id % (THREADS.length - 1))) % THREADS.length;
    }
    this.begin(p);
  }

  private begin(p: Player): void {
    this.human = p;
    this.focus = p;
    this.camX = p.x;
    this.camY = p.y;
    this.startedAt = this.world.time;
    this.controls.reset();
    this.frozen = false;
  }

  /** Volta ao modo vitrine, com a câmera seguindo um adversário. */
  leave(): void {
    if (this.online) {
      this.online.close();
      this.online = null;
      this.human = null;
      this.show(this.local);
      this.focus = this.liveliest();
      this.camX = this.focus.x;
      this.camY = this.focus.y;
    } else if (this.human) {
      this.human.human = false;
      if (this.human.alive) this.world.kill(this.human, null, 'covered');
      this.human.respawnAt = this.world.time;
      this.world.events = [];
      this.human = null;
    }
    this.frozen = false;
  }

  private liveliest(): Player {
    const list = this.world.ranking().slice(0, 12);
    return list[Math.floor(Math.random() * list.length)] ?? this.world.players[0];
  }

  update(_time: number, delta: number): void {
    if (this.online) this.follow(this.online);
    else if (!this.frozen) this.simulate(Math.min(delta, 100) / 1000);
    this.driveSound();
    this.moveCamera(Math.min(delta, 100) / 1000);
    this.render();
  }

  private driveSound(): void {
    const { human } = this;
    if (!human?.alive || human.waiting || this.frozen || this.online?.ended) return this.sound_.drive(null);
    // Com óleo a máquina acelera, e o som sobe um pouco junto.
    const boost = human.speedAt(this.world.time) / human.machine.speed;
    this.sound_.drive(human.machine.id, human.outside, 1 + (boost - 1) * 0.6);
  }

  private follow(online: Online): void {
    online.steer(this.frozen ? null : this.controls.direction(online.me.dir));
    online.update();
    this.present();
  }

  private simulate(seconds: number): void {
    const { world, human } = this;
    if (human?.alive) {
      const want = this.controls.direction(human.dir);
      if (want !== null) {
        human.want = want;
        if (human.waiting) human.dir = want;
        human.waiting = false;
      }
    }
    const steps = Math.max(1, Math.ceil(seconds / (1 / 50)));
    for (let i = 0; i < steps; i++) world.step(seconds / steps);
    this.present();

    for (const p of world.players) {
      if (!p.alive && p !== human && world.time > p.respawnAt) world.spawnBot(p, human ? human.thread : -1);
    }
    if (!this.focus.alive && !human) this.focus = this.liveliest();
  }

  /** Sons e avisos do que acabou de acontecer com o jogador. */
  private present(): void {
    const { world, human } = this;
    for (const e of world.events) {
      if (human && e.player === human) this.humanEvent(e, human);
      else if (human && e.type === 'death' && e.by === human) {
        this.sound_.snip();
        this.popup(e.player.x, e.player.y, 'Cortou a linha!', '#ffe08a');
      }
    }
    world.events = [];
  }

  private humanEvent(e: WorldEvent, human: Player): void {
    if (e.type === 'capture' && e.cells > 0) {
      if (e.cells < 40) return;
      this.sound_.capture(e.cells);
      this.popup(human.x, human.y, `+${formatShare(e.cells)}`, '#ffffff');
    } else if (e.type === 'pickup') {
      this.sound_.pickup();
      const text = { oleo: 'Óleo: mais velocidade', dedal: 'Dedal: aguenta um corte', bobina: 'Bobina: linha mais grossa' }[e.kind];
      this.popup(human.x, human.y, text, '#ffe08a');
    } else if (e.type === 'shield') {
      this.sound_.snip();
      this.popup(human.x, human.y, 'O dedal salvou sua linha', '#bfe6ff');
    } else if (e.type === 'death') {
      this.sound_.lose();
      navigator.vibrate?.([40, 40, 90]);
      this.cameras.main.shake(260, 0.008);
      const best = human.bestCells;
      this.hooks.onDeath({
        cells: best,
        kills: human.kills,
        seconds: this.world.time - this.startedAt,
        rank: 1 + this.world.players.filter((p) => p !== human && p.alive && p.cells > e.cells).length,
        by: e.by?.name ?? null,
        covered: e.cause === 'covered',
      });
    }
  }

  /** Escala que mantém os textos legíveis em telas pequenas, onde a câmera fica mais longe. */
  private textScale(): number {
    const cssZoom = this.zoomNow * this.scale.zoom;
    return Math.max(1, 0.82 / cssZoom);
  }

  private popup(x: number, y: number, text: string, color: string): void {
    const t = this.add
      .text(x, y - SIZE * 0.9, text, {
        fontFamily: '"Figtree Variable", system-ui, sans-serif',
        fontSize: '24px',
        fontStyle: '800',
        color,
        stroke: '#2a2233',
        strokeThickness: 6,
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setScale(this.textScale())
      .setDepth(9);
    this.tweens.add({ targets: t, y: t.y - 60, alpha: { from: 1, to: 0 }, duration: 1300, ease: 'Quad.easeIn', onComplete: () => t.destroy() });
  }

  private moveCamera(dt: number): void {
    const { width, height } = this.scale;
    const ahead = this.human ? 50 : 0;
    const f = this.focus;
    const k = 1 - Math.exp(-dt * (this.human ? 9 : 2.5));
    this.camX += (f.x + Math.cos(f.dir) * ahead - this.camX) * k;
    this.camY += (f.y + Math.sin(f.dir) * ahead - this.camY) * k;

    // Mesma área visível em qualquer proporção de tela: ninguém enxerga mais por ter tela maior.
    const span = 980 * (1 + Math.min(0.4, Math.sqrt(f.cells) / 420));
    const target = Math.max(Math.sqrt(width * height) / span, Math.max(width, height) / MAX_VIEW);
    this.zoomNow = this.zoomNow ? this.zoomNow + (target - this.zoomNow) * (1 - Math.exp(-dt * 3)) : target;
    // Ao abrir ou fechar um dobrável o alvo muda de repente; nunca passar do que a janela comporta.
    this.zoomNow = Math.max(this.zoomNow, Math.max(width, height) / MAX_VIEW);
    const cam = this.cameras.main;
    cam.setZoom(this.zoomNow);
    cam.setScroll(this.camX - width / 2, this.camY - height / 2);
  }

  private render(): void {
    const { world } = this;
    const { width, height } = this.scale;
    const w = width / this.zoomNow;
    const h = height / this.zoomNow;
    const left = this.camX - w / 2;
    const top = this.camY - h / 2;
    // Folga para o tremor da câmera não mostrar as bordas.
    this.territory.update(this, left - 24, top - 24, w + 48, h + 48);

    const pad = SIZE;
    const visible = (x: number, y: number) => x > left - pad && y > top - pad && x < left + w + pad && y < top + h + pad;

    const bob = Math.sin(world.time * 5) * 2.5;
    world.pickups.forEach((k, i) => {
      const img = this.pickupImages[i];
      const show = k.alive && visible(k.x, k.y);
      img.setVisible(show);
      if (show) img.setPosition(k.x, k.y + bob);
    });

    this.threads.clear();
    for (const p of world.players) {
      const body = this.bodies[p.id - 1];
      if (p.alive && (p.trail.length || p.ahead.length)) this.drawThread(p, left - 40, top - 40, left + w + 40, top + h + 40);
      const show = p.alive && visible(p.x, p.y);
      body.root.setVisible(show);
      if (show) this.placeBody(p, body);
    }
    this.hooks.onFrame(world, this.focus, this.human, { w, h });
  }

  private placeBody(p: Player, b: Body): void {
    const look = `${p.machine.id}-${p.thread}`;
    if (b.look !== look) {
      const key = `machine-${look}`;
      if (!this.textures.exists(key)) this.textures.addCanvas(key, drawMachine(p.machine.id, THREADS[p.thread].base));
      const [nx, ny] = NEEDLE[p.machine.id];
      b.image.setTexture(key).setOrigin(nx / ART, ny / ART);
      b.look = look;
    }
    if (b.label.text !== p.name) b.label.setText(p.name);
    b.label.setScale(this.textScale());
    const time = this.world.time;
    const scale = SIZE / ART;
    const beat = Math.sin(time * p.machine.speed * 0.16 + p.id);
    b.root.setPosition(p.x, p.y).setDepth(5 + p.y / 100000 + (p === this.human ? 1 : 0));

    if (p.machine.rotates) {
      // A ponta da agulha olha para a esquerda no desenho.
      b.image.setRotation(p.dir - Math.PI + beat * 0.09).setScale(scale);
      b.shadow.setPosition(-Math.cos(p.dir) * SIZE * 0.4, -Math.sin(p.dir) * SIZE * 0.4 + 10);
      b.shield.setPosition(-Math.cos(p.dir) * SIZE * 0.38, -Math.sin(p.dir) * SIZE * 0.38);
      b.label.setPosition(-Math.cos(p.dir) * SIZE * 0.4, Math.max(22, -Math.sin(p.dir) * SIZE * 0.4 + 24));
    } else {
      const c = Math.cos(p.dir);
      if (Math.abs(c) > 0.2) b.facing = c > 0 ? -1 : 1;
      const [nx, ny] = NEEDLE[p.machine.id];
      const mid = ((ART / 2 - nx) / ART) * SIZE * b.facing;
      const foot = ((214 - ny) / ART) * SIZE;
      b.image.setScale(scale * b.facing, scale * (1 + beat * 0.025)).setRotation(Math.sin(p.dir) * 0.12 * -b.facing);
      b.shadow.setPosition(mid, foot);
      b.shield.setPosition(mid, foot - SIZE * 0.4);
      b.label.setPosition(mid, foot + 8);
    }
    const saved = time < p.graceUntil;
    b.shield.setVisible(p.shield || (saved && Math.sin(time * 30) > 0));
    b.image.setAlpha(saved && Math.sin(time * 30) > 0 ? 0.5 : 1);
  }

  /** Linha solta: contorno, fio e torcidas claras, só no trecho visível. */
  private drawThread(p: Player, x0: number, y0: number, x1: number, y1: number): void {
    const trail = p.ahead.length ? p.trail.concat(p.ahead) : p.trail;
    const runs: number[][] = [];
    let run: number[] | null = null;
    const n = trail.length;
    for (let i = 0; i <= n; i += 2) {
      const x = i < n ? trail[i] : p.x;
      const y = i < n ? trail[i + 1] : p.y;
      if (x > x0 && x < x1 && y > y0 && y < y1) {
        if (!run) {
          run = i ? [trail[i - 2], trail[i - 1]] : [];
          runs.push(run);
        }
        run.push(x, y);
      } else if (run) {
        run.push(x, y);
        run = null;
      }
    }
    if (!runs.length) return;
    const t = THREADS[p.thread];
    const width = YARN_WIDTH[p.yarnAt(this.world.time)];
    const g = this.threads;
    const path = (pts: number[], w: number, color: number, alpha: number, off = 0) => {
      g.lineStyle(w, color, alpha);
      g.beginPath();
      g.moveTo(pts[0], pts[1] + off);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1] + off);
      g.strokePath();
    };
    for (const pts of runs) {
      if (pts.length < 4) continue;
      path(pts, width + 5, 0x2a2233, 0.35, 3);
      path(pts, width + 4, 0x2a2233, 1);
      path(pts, width, t.base, 1);
      g.lineStyle(Math.max(2, width * 0.28), t.accent, 0.95);
      for (let i = 2; i < pts.length; i += 2) {
        const dx = pts[i] - pts[i - 2];
        const dy = pts[i + 1] - pts[i - 1];
        const d = Math.hypot(dx, dy);
        if (d < 3) continue;
        const ux = dx / d;
        const uy = dy / d;
        const mx = (pts[i] + pts[i - 2]) / 2;
        const my = (pts[i + 1] + pts[i - 1]) / 2;
        const s = width * 0.3;
        g.lineBetween(mx - ux * s - uy * s, my - uy * s + ux * s, mx + ux * s + uy * s, my + uy * s - ux * s);
      }
    }
  }
}
