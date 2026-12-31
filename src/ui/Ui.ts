import type { Volumes } from '../audio/Sound';
import type { Online } from '../net/Online';
import { drawMachine, css } from '../render/machineArt';
import { drawSwatch } from '../render/patterns';
import { formatShare, type MatchResult } from '../render/GameScene';
import { CELL, GRID, WORLD } from '../sim/config';
import { MACHINES, THREADS, type Machine } from '../sim/machines';
import { cellInArena, type Player, type World } from '../sim/World';

export interface UiActions {
  /** Falso quando não há servidor configurado: o menu mostra só o jogo local. */
  readonly hasOnline: boolean;
  play(name: string, machine: Machine, thread: number): void;
  /** Entra em uma sala, ou volta ao jogo na sala atual. Falha com uma mensagem para mostrar. */
  playOnline(name: string, machine: Machine, thread: number): Promise<void>;
  /** Situação da sala atual, para o placar. */
  room(world: World): string;
  leave(): void;
  pause(paused: boolean): void;
  mute(muted: boolean): void;
  volumes(v: Volumes): void;
  /** Toca uma amostra do equipamento. */
  preview(machine: Machine): void;
}

interface Saved extends Volumes { name: string; machine: string; thread: number; best: number; muted: boolean }

const KEY = 'sewing.io';

function load(): Saved {
  const base: Saved = { name: '', machine: 'domestica', thread: 0, best: 0, muted: false, music: 0.7, effects: 0.7 };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return base;
  }
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const MAP = 160;

function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

interface Row { place: number; name: string; cells: number; thread: number; mine: boolean }

function placeRow({ place, name, cells, thread, mine }: Row): HTMLLIElement {
  const li = document.createElement('li');
  if (mine) li.className = 'me';
  li.style.setProperty('--c', css(THREADS[thread].base));
  for (const text of [`${place}`, name, formatShare(cells)]) {
    li.append(Object.assign(document.createElement('span'), { textContent: text }));
  }
  return li;
}

export class Ui {
  readonly saved = load();
  private playing = false;
  private paused = false;
  private online = false;
  private joining = false;
  private nextBoard = 0;
  /** Última rodada vista; zero ao entrar em uma sala. */
  private roundSeen = 0;
  private readonly mapCtx = el<HTMLCanvasElement>('map').getContext('2d')!;
  private readonly mapImage = this.mapCtx.createImageData(MAP, MAP);

  constructor(private readonly actions: UiActions) {
    if (!MACHINES.some((m) => m.id === this.saved.machine)) this.saved.machine = 'domestica';
    if (!THREADS[this.saved.thread]) this.saved.thread = 0;
    el<HTMLInputElement>('name').value = this.saved.name;
    this.buildMachines();
    this.buildThreads();
    this.refreshMenu();

    el<HTMLFormElement>('setup').addEventListener('submit', (e) => {
      e.preventDefault();
      this.online = this.actions.hasOnline && (e as SubmitEvent).submitter?.id !== 'solo';
      void this.start();
    });
    el('again').addEventListener('click', () => void this.start());
    el('change').addEventListener('click', () => this.toMenu());
    el('pause').addEventListener('click', () => this.setPaused(true));
    el('resume').addEventListener('click', () => this.setPaused(false));
    el('quit').addEventListener('click', () => this.toMenu());
    el('round-quit').addEventListener('click', () => this.toMenu());
    for (const b of document.querySelectorAll('.mute')) b.addEventListener('click', () => this.toggleMute());
    if (this.actions.hasOnline) {
      el('online').hidden = false;
      el('solo').textContent = 'Sozinho';
      el('solo').classList.add('second');
    } else el('online').remove();
    this.showMute();
    this.bindVolume('music');
    this.bindVolume('effects');

    const full = document.querySelectorAll<HTMLElement>('.full');
    for (const b of full) {
      b.hidden = !document.fullscreenEnabled;
      b.addEventListener('click', () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => {});
      });
    }
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.playing) this.setPaused(!this.paused);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.playing) this.setPaused(true);
    });
    this.show('menu');
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      // Navegação privada: segue sem guardar.
    }
  }

  private show(screen: 'menu' | 'game' | 'over' | 'paused' | 'round'): void {
    document.body.dataset.screen = screen;
    el('menu').hidden = screen !== 'menu';
    el('hud').hidden = screen === 'menu' || screen === 'over' || screen === 'round';
    el('over').hidden = screen !== 'over';
    el('paused').hidden = screen !== 'paused';
    el('round').hidden = screen !== 'round';
  }

  private get machine(): Machine {
    return MACHINES.find((m) => m.id === this.saved.machine)!;
  }

  private buildMachines(): void {
    const list = el('machines');
    for (const m of MACHINES) {
      const label = document.createElement('label');
      label.className = 'machine';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'machine';
      input.value = m.id;
      input.checked = m.id === this.saved.machine;
      input.addEventListener('change', () => {
        this.saved.machine = m.id;
        this.refreshMenu();
        this.actions.preview(m);
      });
      const art = document.createElement('span');
      art.className = 'art';
      const name = document.createElement('span');
      name.textContent = m.name;
      label.append(input, art, name);
      list.append(label);
    }
  }

  private buildThreads(): void {
    const list = el('threads');
    THREADS.forEach((t, i) => {
      const label = document.createElement('label');
      label.title = t.name;
      label.style.setProperty('--c', css(t.base));
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'thread';
      input.checked = i === this.saved.thread;
      input.setAttribute('aria-label', t.name);
      input.addEventListener('change', () => {
        this.saved.thread = i;
        this.refreshMenu();
      });
      label.append(input);
      list.append(label);
    });
  }

  private refreshMenu(): void {
    const m = this.machine;
    const t = THREADS[this.saved.thread];
    document.querySelectorAll('#machines .art').forEach((slot, i) => slot.replaceChildren(drawMachine(MACHINES[i].id, t.base)));
    drawSwatch(el<HTMLCanvasElement>('swatch'), m.pattern, t.base, t.accent);
    el('chosen-art').replaceChildren(drawMachine(m.id, t.base));
    el('chosen-name').textContent = m.name;
    el('chosen-era').textContent = m.era;
    el('chosen-stitch').textContent = m.stitch;
    const bar = (id: string, value: number) => el(id).style.setProperty('--v', String(Math.max(0.08, value)));
    bar('stat-speed', (m.speed - 140) / 106);
    bar('stat-turn', (m.turn - 3) / 4.2);
    bar('stat-yarn', (m.yarn + 0.4) / 3.4);
    bar('stat-start', (m.start - 3) / 5);
    const best = el('best');
    best.hidden = !this.saved.best;
    best.textContent = `Seu recorde: ${formatShare(this.saved.best)} do bastidor`;
    this.save();
  }

  private async start(): Promise<void> {
    if (this.joining) return;
    this.saved.name = el<HTMLInputElement>('name').value.trim().slice(0, 16);
    this.save();
    (document.activeElement as HTMLElement | null)?.blur();
    const name = this.saved.name || (this.online ? 'Visitante' : 'Você');
    this.notice(this.online ? 'Entrando na sala…' : '');
    if (this.online && !(await this.join(name))) return;
    this.playing = true;
    this.paused = false;
    this.show('game');
    const hint = el('hint');
    hint.classList.remove('gone');
    setTimeout(() => hint.classList.add('gone'), 6500);
    if (!this.online) this.actions.play(name, this.machine, this.saved.thread);
  }

  private async join(name: string): Promise<boolean> {
    const buttons = document.querySelectorAll<HTMLButtonElement>('footer .primary, #again, #change');
    this.joining = true;
    for (const b of buttons) b.disabled = true;
    try {
      await this.actions.playOnline(name, this.machine, this.saved.thread);
      this.notice('');
      return true;
    } catch (error) {
      this.lost((error as Error).message);
      return false;
    } finally {
      this.joining = false;
      for (const b of buttons) b.disabled = false;
    }
  }

  private notice(text: string): void {
    el('net').textContent = text;
    el('net').hidden = !text;
  }

  /** A sala online acabou sem o jogador pedir: volta ao menu e explica. */
  lost(message: string): void {
    this.toMenu();
    this.notice(message);
  }

  private toMenu(): void {
    this.playing = this.paused = false;
    this.roundSeen = 0;
    this.actions.leave();
    this.refreshMenu();
    this.show('menu');
  }

  private setPaused(paused: boolean): void {
    if (!this.playing || paused === this.paused) return;
    this.paused = paused;
    this.actions.pause(paused);
    el('paused-title').textContent = this.online ? 'Ajustes' : 'Pausa para o café';
    el('paused-online').hidden = !this.online;
    this.show(paused ? 'paused' : 'game');
    if (paused) el('resume').focus();
  }

  private toggleMute(): void {
    this.saved.muted = !this.saved.muted;
    this.save();
    this.actions.mute(this.saved.muted);
    this.showMute();
  }

  private bindVolume(kind: keyof Volumes): void {
    const input = el<HTMLInputElement>(`volume-${kind}`);
    const saved = this.saved[kind];
    if (typeof saved !== 'number' || !(saved >= 0 && saved <= 1)) this.saved[kind] = 0.7;
    input.value = String(Math.round(this.saved[kind] * 100));
    input.addEventListener('input', () => {
      this.saved[kind] = Number(input.value) / 100;
      this.actions.volumes(this.saved);
    });
    input.addEventListener('change', () => {
      this.save();
      // Na pausa a máquina está parada: uma amostra mostra como ficou.
      if (kind === 'effects') this.actions.preview(this.machine);
    });
  }

  private showMute(): void {
    for (const b of document.querySelectorAll('.mute')) {
      b.setAttribute('aria-pressed', String(this.saved.muted));
      b.setAttribute('aria-label', this.saved.muted ? 'Ligar som' : 'Desligar som');
    }
  }

  /** Guarda a área se for recorde. */
  private beat(cells: number): boolean {
    if (cells <= this.saved.best) return false;
    this.saved.best = cells;
    this.save();
    return true;
  }

  gameOver(r: MatchResult): void {
    this.playing = false;
    const record = this.beat(r.cells);
    el('over-reason').textContent = r.covered
      ? `${r.by ?? 'Alguém'} costurou por cima de todo o seu tecido.`
      : `${r.by ?? 'Alguém'} cortou a sua linha.`;
    el('over-area').textContent = formatShare(r.cells);
    el('over-rank').textContent = `${r.rank}º`;
    el('over-kills').textContent = String(r.kills);
    el('over-time').textContent = formatClock(Math.round(r.seconds));
    el('over-record').hidden = !record;
    // Um instante para ver a linha se desfazer antes do painel.
    setTimeout(() => {
      if (this.playing || ['menu', 'round'].includes(document.body.dataset.screen!)) return;
      this.show('over');
      el('again').focus();
    }, 900);
  }

  /** Acompanha a rodada da sala a cada quadro: relógio, classificação final e passagem para a próxima. */
  round(online: Online | null): void {
    const clock = el('clock');
    clock.hidden = !online;
    if (!online) return;
    this.roundSeen ||= online.round;
    if (online.ended) {
      if (document.body.dataset.screen !== 'round') this.roundOver(online);
      el('round-next').textContent = `Próxima rodada em ${Math.ceil(online.untilNext)} s`;
      return;
    }
    if (this.roundSeen !== online.round) {
      this.roundSeen = online.round;
      this.playing = true;
      this.paused = false;
      this.show('game');
    }
    const left = Math.ceil(online.remaining);
    clock.textContent = left > 60 ? `Faltam ${formatClock(left)}` : `Últimos segundos: ${left}`;
    clock.classList.toggle('last', left <= 60);
  }

  private roundOver({ ended }: Online): void {
    const { top, you } = ended!;
    this.playing = this.paused = false;
    const first = top[0];
    el('round-winner').textContent = you?.place === 1 ? 'Você venceu!' : first ? `${first.name} venceu com ${formatShare(first.cells)} do bastidor.` : '';
    el('round-top').replaceChildren(...top.map((row) => placeRow({ ...row, mine: row.place === you?.place })));
    el('round-mine').hidden = !you;
    if (you) {
      this.beat(you.best);
      el('round-place').textContent = `${you.place}º`;
      el('round-area').textContent = formatShare(you.cells);
      el('round-best').textContent = formatShare(you.best);
      el('round-kills').textContent = String(you.kills);
    }
    this.show('round');
  }

  frame(world: World, focus: Player, human: Player | null, view: { w: number; h: number }): void {
    if (!human || (world.time < this.nextBoard && world.time > this.nextBoard - 1)) return;
    this.nextBoard = world.time + 0.4;
    this.board(world, human);
    this.map(world, focus, view);
    const status = el('status');
    const left = (until: number) => Math.ceil(until - world.time);
    const items = [
      world.time < human.turboUntil && `Óleo ${left(human.turboUntil)} s`,
      world.time < human.wideUntil && `Bobina ${left(human.wideUntil)} s`,
      human.shield && 'Dedal',
      this.online && this.actions.room(world),
    ].filter(Boolean) as string[];
    status.replaceChildren(...items.map((t) => Object.assign(document.createElement('span'), { textContent: t })));
  }

  private board(world: World, human: Player): void {
    const ranking = world.ranking();
    const mine = ranking.indexOf(human);
    el('my-area').textContent = formatShare(human.cells);
    el('my-kills').textContent = human.kills === 1 ? '1 corte' : `${human.kills} cortes`;
    const row = (p: Player, place: number) => placeRow({ place, name: p.name, cells: p.cells, thread: p.thread, mine: p === human });
    const rows = ranking.slice(0, 5).map((p, i) => row(p, i + 1));
    if (mine >= 5) rows.push(row(human, mine + 1));
    el('ranking').replaceChildren(...rows);
  }

  private map(world: World, focus: Player, view: { w: number; h: number }): void {
    const { data } = this.mapImage;
    const step = GRID / MAP;
    const colors = world.players.map((p) => THREADS[p.thread].base);
    for (let y = 0; y < MAP; y++) {
      for (let x = 0; x < MAP; x++) {
        const cx = Math.floor((x + 0.5) * step);
        const cy = Math.floor((y + 0.5) * step);
        const o = (y * MAP + x) * 4;
        const id = world.owner[cy * GRID + cx];
        const c = id ? colors[id - 1] : 0xece0c8;
        data[o] = c >> 16;
        data[o + 1] = (c >> 8) & 255;
        data[o + 2] = c & 255;
        data[o + 3] = cellInArena(cx, cy) ? 255 : 0;
      }
    }
    const ctx = this.mapCtx;
    ctx.putImageData(this.mapImage, 0, 0);
    const k = MAP / WORLD;
    ctx.strokeStyle = '#2a2233';
    ctx.lineWidth = 1.5;
    ctx.strokeRect((focus.x - view.w / 2) * k, (focus.y - view.h / 2) * k, view.w * k, view.h * k);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(focus.x * k, focus.y * k, Math.max(3, CELL * k), 0, 7);
    ctx.fill();
    ctx.stroke();
  }
}
