import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM } from '../src/net/protocol';
import { GameRoom, load } from './GameRoom';

const port = Number(process.env.PORT) || 2567;

const server = new Server({
  greet: false,
  transport: new WebSocketTransport({ maxPayload: 4096, pingInterval: 5000, pingMaxRetries: 3 }),
  express: (app) => {
    app.get('/saude', (_req: unknown, res: { json(body: object): void }) => {
      res.json({ ok: true, ...load });
    });
  },
});

server.define(ROOM, GameRoom);
await server.listen(port);
console.log(`Servidor do Sewing.io na porta ${port}`);
