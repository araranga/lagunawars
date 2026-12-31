import express from 'express';
import cors from 'cors';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { monitor } from '@colyseus/monitor';
import { createServer } from 'node:http';
import { ArenaRoom } from './room.js';

const PORT = Number(process.env.PORT ?? 2567);
const app = express();
app.use(cors());
app.use(express.json());

const gameServer = new Server({
  transport: new WebSocketTransport({ server: createServer(app) }),
});

gameServer.define('arena', ArenaRoom);
app.use('/colyseus', monitor());

gameServer.listen(PORT);
console.log(`LagunaWars server listening on ws://localhost:${PORT}`);
