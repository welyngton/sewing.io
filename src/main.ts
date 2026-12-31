import '@fontsource/shrikhand/latin-400.css';
import '@fontsource-variable/figtree';
import './style.css';
import Phaser from 'phaser';
import { Sound } from './audio/Sound';
import { Controls } from './controls';
import type { Online } from './net/Online';
import { server } from './net/server';
import { GameScene } from './render/GameScene';
import { Ui } from './ui/Ui';

const stage = document.getElementById('stage')!;

/** Nitidez da tela, limitada para celulares e monitores grandes continuarem fluidos. */
function density(): number {
  const area = Math.max(1, stage.clientWidth * stage.clientHeight);
  return Math.max(0.75, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3_700_000 / area)));
}

async function boot(): Promise<void> {
  // Os nomes sobre as máquinas são desenhados em textura: a fonte precisa estar pronta antes.
  await Promise.race([
    document.fonts.load('700 16px "Figtree Variable"'),
    new Promise((done) => setTimeout(done, 1500)),
  ]);

  const controls = new Controls(stage);
  let ui: Ui;
  let online: Online | null = null;
  const sound = new Sound();
  const scene = new GameScene(controls, sound, {
    onDeath: (result) => ui.gameOver(result),
    onFrame: (world, focus, human, view) => ui?.frame(world, focus, human, view),
  });
  ui = new Ui({
    hasOnline: server !== null,
    playOnline: async (name, machine, thread) => {
      const options = { name, machine: machine.id, thread };
      if (online?.open) return online.play(options);
      // O módulo de rede só é baixado por quem joga online.
      const { Online } = await import('./net/Online');
      const joined = await Online.join(server!, options);
      online = joined;
      joined.onLost = (message) => {
        if (online !== joined) return;
        online = null;
        ui.lost(message);
      };
      scene.playOnline(joined);
    },
    room: (world) => {
      if (online?.reconnecting) return 'Reconectando…';
      const people = world.players.filter((p) => p.human).length;
      return people === 1 ? '1 pessoa na sala' : `${people} pessoas na sala`;
    },
    play: (name, machine, thread) => {
      scene.play(name, machine, thread);
    },
    leave: () => {
      online = null;
      scene.leave();
    },
    pause: (paused) => {
      scene.frozen = paused;
      controls.reset();
    },
    mute: (muted) => sound.setMuted(muted),
    volumes: (v) => sound.setVolumes(v),
    preview: (machine) => sound.preview(machine.id),
  });
  sound.setMuted(ui.saved.muted);
  sound.setVolumes(ui.saved);

  const d = density();
  const game = new Phaser.Game({
    type: Phaser.WEBGL,
    parent: stage,
    backgroundColor: '#22304f',
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: { antialias: true, powerPreference: 'high-performance' },
    scale: {
      mode: Phaser.Scale.NONE,
      width: Math.round(stage.clientWidth * d),
      height: Math.round(stage.clientHeight * d),
      zoom: 1 / d,
    },
    scene,
  });

  // Cobre girar o aparelho, abrir ou fechar um dobrável, tela dividida e zoom do navegador.
  new ResizeObserver(() => {
    if (!stage.clientWidth || !stage.clientHeight) return;
    const k = density();
    game.scale.resize(Math.round(stage.clientWidth * k), Math.round(stage.clientHeight * k));
    // Depois do resize: no modo NONE é o setZoom que atualiza o tamanho CSS do canvas.
    game.scale.setZoom(1 / k);
  }).observe(stage);

  if (import.meta.env.DEV) Object.assign(window, { game, scene, ui, sound });
}

boot().catch((error) => {
  console.error(error);
  document.getElementById('unsupported')!.hidden = false;
  document.getElementById('menu')!.hidden = true;
});
