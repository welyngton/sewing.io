# Sewing.io

Jogo 2D de navegador em que máquinas de costura, teares e agulhas disputam o tecido de um bastidor gigante. Feito com [Phaser](https://phaser.io) e TypeScript. Dá para jogar sozinho, só no navegador, ou online, com salas na Cloudflare.

**Jogar:** https://welyngton.github.io/sewing.io/

## Como se joga

- Saia do seu tecido e volte para fechar uma área. Ela recebe o ponto do seu equipamento.
- Fora do seu tecido, a linha fica solta. Se um adversário passar por cima dela, você perde.
- Corte a linha dos outros para eliminá-los.
- Agulhas e teares são lentos, mas a linha grossa captura mais. As industriais são rápidas, com linha fina.
- Pelo mapa há óleo (velocidade), dedal (aguenta um corte) e bobina (linha mais grossa).
- O mapa mostra os competidores até mais ou menos o dobro da distância que a tela alcança. O resto fica sob névoa, menos o seu tecido. O alcance é `REACH`, em `src/ui/Minimap.ts`.

Controles: arrastar o dedo em qualquer lugar, mouse, setas ou WASD. `Esc` pausa.

## Desenvolvimento

```sh
npm install
npm run dev      # servidor local
npm test         # regras do jogo e partida simulada
npm run build    # gera dist/
```

Para o online na sua máquina, em dois terminais:

```sh
npm run server                                        # salas em http://localhost:8787
VITE_SERVER_URL=http://localhost:8787 npm run dev     # jogo ligado a elas
```

| Pasta | Conteúdo |
| --- | --- |
| `src/sim` | Regras, equipamentos e adversários, sem depender do Phaser |
| `src/render` | Cena, shader do território, texturas dos pontos e desenho das máquinas |
| `src/audio` | Música tema (partitura em `theme.ts`), sons dos equipamentos e efeitos, tudo sintetizado |
| `src/net` | Partidas online: formato das mensagens, cópia da sala no navegador e previsão do movimento |
| `src/ui` | Menu, placar e minimapa em HTML |
| `server` | Servidor das salas, que roda as mesmas regras de `src/sim` em [Durable Objects](https://developers.cloudflare.com/durable-objects/), ranking e login |

Os adversários automáticos se dividem em três temperamentos, um terço cada: bobos (saídas longas e distraídas, fáceis de cortar), medianos e espertos. Os números ficam em `STYLES`, em `src/sim/bots.ts`.

Para criar um equipamento, adicione a entrada em `src/sim/machines.ts`, o desenho em `src/render/machineArt.ts`, o ponto em `src/render/patterns.ts` e o som em `src/audio/machineSounds.ts`.

Cada push na `main` testa, compila e publica pelo workflow `deploy.yml` (em Settings > Pages, a origem deve ser "GitHub Actions").

## Servidor online

O servidor decide tudo: posições, cortes e áreas. O navegador só envia a direção desejada, prevê a própria máquina para responder na hora e mostra as outras uma fração de segundo atrás. Cada sala tem 60 competidores, até 30 deles pessoas, e adversários automáticos ocupam as vagas livres. Se mudar as regras ou o formato das mensagens, aumente `PROTOCOL` em `src/net/protocol.ts`: páginas antigas passam a pedir para recarregar.

### Rodadas

Cada rodada online dura 3 minutos (`ROUND_MINUTES`, em `wrangler.jsonc`) e começa quando a primeira pessoa entra na sala. No fim, o mapa para, todos veem a classificação por 10 segundos e uma rodada nova começa em um mapa zerado, com as mesmas pessoas. Ganha quem tem mais tecido no instante em que o tempo acaba. `standings()`, em `src/sim/standings.ts`, monta a classificação, e `finish()`, em `server/GameRoom.ts`, é chamado uma vez por rodada. Se a sala esvazia antes, ela fecha sem classificação.

### Publicar na Cloudflare (plano grátis)

1. No [painel da Cloudflare](https://dash.cloudflare.com/?to=/:account/workers-and-pages), escolha **Create application**, conecte o GitHub e selecione este repositório.
2. Use o nome `sewing-io` (o mesmo de `wrangler.jsonc`) e a branch `main`. O comando de publicação é `npx wrangler deploy`.
3. Com o endereço `https://sewing-io.<sua-conta>.workers.dev`, crie o arquivo `.env.production` na raiz com `VITE_SERVER_URL=` e o endereço. O botão "Jogar online" aparece na próxima publicação do site. Para testar antes, abra o jogo com `?servidor=` e o endereço.

Depois disso, cada push na `main` atualiza também o servidor e interrompe as partidas em andamento.

### Ranking e login

O ranking do dia, da semana (começa na segunda) e do mês vira à meia-noite de Brasília e soma os pontos das partidas online: 10 por 1% do bastidor na maior área da pessoa e 5 por corte. A regra fica em `score`, em `src/net/ranking.ts`, e os dados no Durable Object `Ranking`, em SQLite. Para zerar os pontos de todos, mantendo os logins, aumente `SEASON` em `server/scores.ts`.

Cada aparelho sorteia uma chave e pontua sem cadastro. Quem entra com o Google liga o aparelho à conta, e o servidor guarda só um resumo do número dela. O ID do cliente OAuth, que é público, fica em `GOOGLE_CLIENT_ID`, em `wrangler.jsonc`; vazio, o login não aparece. No Google Cloud, o endereço do site precisa estar nas origens JavaScript autorizadas desse cliente.

### Limites do plano grátis

Os [limites](https://developers.cloudflare.com/durable-objects/platform/pricing/) zeram à meia-noite UTC (21h em Brasília). Passando deles, o online para até a virada, sem cobrança, e o jogo sozinho continua funcionando.

- **Tempo:** 13.000 GB-s por dia, ou cerca de 28 horas de sala aberta, somando todas. Por isso a sala desliga quando esvazia, e a segunda só abre com a primeira cheia.
- **Mensagens:** 100 mil requisições por dia, e 20 mensagens recebidas contam como uma. O navegador manda no máximo 10 por segundo, o que dá pelo menos 55 horas de jogo por dia, somando todas as pessoas.

`MAX_ROOMS`, `PEOPLE_PER_ROOM`, `ROUND_MINUTES` e os sites autorizados (`ORIGINS`) ficam em `wrangler.jsonc`.
