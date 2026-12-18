import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import { Server } from 'socket.io';
import { ClientToServerEvents, ServerToClientEvents, GAME_VERSION } from '@corsairs/shared';
import { detectJoinUrlBase, generateRoomCode } from './network.js';
import { GameRoom } from './GameRoom.js';

const PORT = Number(process.env.PORT || 3001);
const WEB_PORT = Number(process.env.WEB_PORT || (process.env.NODE_ENV === 'production' ? PORT : 5173));

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

const rooms = new Map<string, GameRoom>();
const socketRoomMap = new Map<string, { roomCode: string; isTv: boolean }>();
const joinUrlBase = detectJoinUrlBase(WEB_PORT);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: GAME_VERSION, activeRooms: rooms.size, joinUrlBase });
});

// In production, serve the built Vite frontend from apps/web/dist on the same port!
const webDistDir = path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

io.on('connection', (socket) => {
  // TV Host creates a fresh room
  socket.on('tv:create_room', (cb) => {
    const code = generateRoomCode(new Set(rooms.keys()));
    const room = new GameRoom(code, joinUrlBase, io);
    rooms.set(code, room);
    socket.join(code);
    socketRoomMap.set(socket.id, { roomCode: code, isTv: true });
    cb({ roomCode: code, joinUrlBase });
    socket.emit('room:snapshot', room.getSnapshot());
  });

  // TV Host attaches to an existing room (e.g. created first by a player's phone!)
  socket.on('tv:attach_room', ({ roomCode }, cb) => {
    const code = (roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      cb({ ok: false, error: 'קוד חדר לא נמצא!' });
      return;
    }
    socket.join(code);
    socketRoomMap.set(socket.id, { roomCode: code, isTv: true });
    cb({ ok: true });
    socket.emit('room:snapshot', room.getSnapshot());
  });

  // Auto-Admin Room Creation directly from a player's phone
  socket.on('player:create_room', ({ name, sessionToken }, cb) => {
    const code = generateRoomCode(new Set(rooms.keys()));
    const room = new GameRoom(code, joinUrlBase, io);
    rooms.set(code, room);
    const res = room.joinPlayer(socket, name, sessionToken, true);
    if (res.ok) {
      socketRoomMap.set(socket.id, { roomCode: code, isTv: false });
      cb({ ok: true, roomCode: code, playerId: res.playerId });
    } else {
      cb({ ok: false, error: res.error });
    }
  });

  // Player joins an existing room (first player in a TV-created room automatically becomes Admin!)
  socket.on('player:join', ({ roomCode, name, sessionToken }, cb) => {
    const code = (roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      cb({ ok: false, error: 'חדר לא נמצא! בדקו את הקוד שעל הטלוויזיה.' });
      return;
    }
    const res = room.joinPlayer(socket, name, sessionToken, false);
    if (res.ok) {
      socketRoomMap.set(socket.id, { roomCode: code, isTv: false });
    }
    cb(res);
  });

  const withRoom = (fn: (room: GameRoom, isTv: boolean) => void) => {
    const meta = socketRoomMap.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    fn(room, meta.isTv);
  };

  socket.on('player:select_captain', ({ captainId }) =>
    withRoom((room) => room.selectCaptain(socket.id, captainId))
  );
  socket.on('admin:set_expansions', (patch) =>
    withRoom((room, isTv) => room.setExpansions(socket.id, patch, isTv))
  );
  socket.on('admin:randomize_map', () =>
    withRoom((room, isTv) => room.randomizeMap(socket.id, isTv))
  );
  socket.on('admin:start_match', () =>
    withRoom((room, isTv) => room.startMatch(socket.id, isTv))
  );
  socket.on('admin:reset_room', () =>
    withRoom((room, isTv) => room.resetRoom(socket.id, isTv))
  );
  socket.on('admin:toggle_pause', () =>
    withRoom((room, isTv) => room.togglePause(socket.id, isTv))
  );
  socket.on('admin:add_bot', () =>
    withRoom((room) => room.addBotPlayer(socket.id))
  );
  socket.on('turn:roll_dice', () => withRoom((room) => room.rollDice(socket.id)));
  socket.on('turn:end', () => withRoom((room) => room.endTurn(socket.id)));

  socket.on('ship:set_waypoint', (wp) => withRoom((room) => room.setWaypoint(socket.id, wp)));
  socket.on('ship:toggle_anchor', () => withRoom((room) => room.toggleAnchor(socket.id)));
  socket.on('ship:fire_broadside', ({ side }) =>
    withRoom((room) => room.fireBroadside(socket.id, side))
  );
  socket.on('ship:sprint', () => withRoom((room) => room.triggerSprint(socket.id)));

  socket.on('island:upgrade', ({ islandId, upgrade }) =>
    withRoom((room) => room.upgradeIsland(socket.id, islandId, upgrade))
  );

  socket.on('trade:propose', ({ toPlayerId, offer, request }) =>
    withRoom((room) => room.proposeTrade(socket.id, toPlayerId, offer, request))
  );
  socket.on('trade:respond', ({ tradeId, accept }) =>
    withRoom((room) => room.respondTrade(socket.id, tradeId, accept))
  );

  socket.on('card:play', ({ instanceId, targetPlayerId }) =>
    withRoom((room) => room.playChaosCard(socket.id, instanceId, targetPlayerId))
  );
  socket.on('interrupt:pass', () => withRoom((room) => room.passInterrupt(socket.id)));

  socket.on('disconnect', () => {
    const meta = socketRoomMap.get(socket.id);
    if (meta) {
      const room = rooms.get(meta.roomCode);
      room?.handleDisconnect(socket.id);
      socketRoomMap.delete(socket.id);
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🏴‍☠️ Corsairs of the Archipelago Server running on http://0.0.0.0:${PORT}`);
  console.log(`📱 LAN QR Join Base: ${joinUrlBase}`);
});
