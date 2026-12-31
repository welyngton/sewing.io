# Sewing.io

Jogo 2D de navegador em que máquinas de costura, teares e agulhas disputam o tecido de um bastidor gigante. Feito com [Phaser](https://phaser.io) e TypeScript. Dá para jogar sozinho, só no navegador, ou online, com um servidor próprio.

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

Para o online na sua máquina, em dois terminais:

```sh
cd server && npm install && npm run dev               # servidor em http://localhost:2567
VITE_SERVER_URL=http://localhost:2567 npm run dev     # jogo ligado a ele
```

| Pasta | Conteúdo |
| --- | --- |
| `src/sim` | Regras, equipamentos e adversários, sem depender do Phaser |
| `src/render` | Cena, shader do território, texturas dos pontos e desenho das máquinas |
| `src/audio` | Música tema (partitura em `theme.ts`), sons dos equipamentos e efeitos, tudo sintetizado |
| `src/net` | Partidas online: formato das mensagens, cópia da sala no navegador e previsão do movimento |
| `src/ui` | Menu, placar e minimapa em HTML |
| `server` | Servidor das salas ([Colyseus](https://colyseus.io)), que roda as mesmas regras de `src/sim` |
| `infra/oracle` | Criação do servidor na Oracle Cloud |

Para criar um equipamento, adicione a entrada em `src/sim/machines.ts`, o desenho em `src/render/machineArt.ts`, o ponto em `src/render/patterns.ts` e o som em `src/audio/machineSounds.ts`.

Cada push na `main` testa, compila e publica pelo workflow `deploy.yml` (em Settings > Pages, a origem deve ser "GitHub Actions").

## Servidor online

O servidor decide tudo: posições, cortes e áreas. O navegador só envia a direção desejada. Cada sala tem 60 competidores, até 30 deles pessoas, e adversários automáticos ocupam as vagas livres. Se mudar as regras ou o formato das mensagens, aumente `PROTOCOL` em `src/net/protocol.ts`: páginas antigas passam a pedir para recarregar.

### Instalar na Oracle Cloud (Always Free)

[![Deploy to Oracle Cloud](https://oci-resourcemanager-plugin.plugins.oci.oraclecloud.com/latest/deploy-to-oracle-cloud.svg)](https://cloud.oracle.com/resourcemanager/stacks/create?zipUrl=https://github.com/welyngton/sewing.io/releases/download/oracle/sewing-oracle.zip)

1. Clique no botão, entre na sua conta, aceite os termos e avance até **Create**, com **Run apply** marcado.
2. Espere o fim da criação e uns 10 minutos da instalação. O link **Testar o servidor** deve responder `"ok":true`.
3. Crie o arquivo `.env.production` na raiz do repositório com `VITE_SERVER_URL=` e o **Endereço do servidor**. O botão "Jogar online" aparece na próxima publicação. Para testar antes, abra o jogo com `?servidor=` e o endereço.

Se aparecer "Out of host capacity", falta vaga na região: tente mais tarde ou troque o tipo de máquina para `VM.Standard.E2.1.Micro`.

A máquina busca a `main` a cada 10 minutos e se atualiza sozinha; se o servidor tiver mudado, as partidas em andamento são interrompidas. Sem domínio próprio, o endereço vem do [sslip.io](https://sslip.io), um serviço gratuito de terceiros. Os limites `PEOPLE_PER_ROOM` e `MAX_ROOMS` podem ser definidos em `/etc/sewing.env`.
