# Sewing.io

Jogo 2D de navegador em que máquinas de costura, teares e agulhas disputam o tecido de um bastidor gigante. Feito com [Phaser](https://phaser.io) e TypeScript, sem servidor.

**Jogar:** https://welyngton.github.io/sewing.io/

## Como se joga

- Saia do seu tecido e volte para fechar uma área. Ela recebe o ponto do seu equipamento.
- Fora do seu tecido, a linha fica solta. Se um adversário passar por cima dela, você perde.
- Corte a linha dos outros para eliminá-los.
- Agulhas e teares são lentos, mas a linha grossa captura mais. As industriais são rápidas, com linha fina.
- Pelo mapa há óleo (velocidade), dedal (aguenta um corte) e bobina (linha mais grossa).

Controles: arrastar o dedo em qualquer lugar, mouse, setas ou WASD. `Esc` pausa.

## Desenvolvimento

```sh
npm install
npm run dev      # servidor local
npm test         # regras do jogo e partida simulada
npm run build    # gera dist/
```

| Pasta | Conteúdo |
| --- | --- |
| `src/sim` | Regras, equipamentos e adversários, sem depender do Phaser |
| `src/render` | Cena, shader do território, texturas dos pontos e desenho das máquinas |
| `src/audio` | Música tema (partitura em `theme.ts`), sons dos equipamentos e efeitos, tudo sintetizado |
| `src/ui` | Menu, placar e minimapa em HTML |

Para criar um equipamento, adicione a entrada em `src/sim/machines.ts`, o desenho em `src/render/machineArt.ts`, o ponto em `src/render/patterns.ts` e o som em `src/audio/machineSounds.ts`.

Cada push na `main` testa, compila e publica pelo workflow `deploy.yml` (em Settings > Pages, a origem deve ser "GitHub Actions").
