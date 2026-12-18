import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { HERO_LIST } from './shared/heroes.ts';
import type {
  ClientMessage,
  HeroId,
  LobbyPlayer,
  PublicRoomInfo,
  ServerMessage,
  Team,
} from './shared/mobaTypes.ts';
import { MobaMatch } from './server/mobaEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSession {
  id: string;
  ws: WebSocket;
  name: string;
  roomCode: string | null;
}

interface GameRoom {
  code: string;
  phase: 'lobby' | 'playing' | 'ended';
  teamSize: 3 | 5;
  players: Map<string, LobbyPlayer>;
  clients: Set<string>;
  match: MobaMatch | null;
  countdown: number | null;
  emptySince: number | null;
}

const clients = new Map<string, ClientSession>();
const rooms = new Map<string, GameRoom>();
let nextClientSeq = 1;

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sendToClient(client: ClientSession, msg: ServerMessage): void {
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify(msg));
  }
}

function broadcastLobby(room: GameRoom): void {
  const list = Array.from(room.players.values());
  for (const cid of room.clients) {
    const c = clients.get(cid);
    if (!c) continue;
    sendToClient(c, {
      type: 'lobby_state',
      code: room.code,
      phase: room.phase,
      teamSize: room.teamSize,
      players: list,
      countdown: room.countdown,
      myPlayerId: c.id,
    });
  }
}

function getPublicRooms(): PublicRoomInfo[] {
  const out: PublicRoomInfo[] = [];
  for (const room of rooms.values()) {
    if (room.phase === 'ended') continue;
    const host = Array.from(room.players.values()).find((p) => p.isHost) ?? Array.from(room.players.values())[0];
    out.push({
      code: room.code,
      phase: room.phase,
      humanCount: room.clients.size,
      maxHumans: room.teamSize * 2,
      hostName: host?.name ?? 'Commander',
      matchTime: room.match ? Math.floor(room.match.matchTime) : 0,
    });
  }
  return out.slice(0, 12);
}

function pickBalancedTeam(room: GameRoom): Team {
  let blue = 0;
  let red = 0;
  for (const p of room.players.values()) {
    if (p.team === 'blue') blue++;
    else red++;
  }
  return blue <= red ? 'blue' : 'red';
}

function pickUnusedHero(room: GameRoom, team: Team): HeroId {
  const used = new Set(
    Array.from(room.players.values())
      .filter((p) => p.team === team)
      .map((p) => p.heroId),
  );
  const free = HERO_LIST.find((h) => !used.has(h.id));
  return free ? free.id : HERO_LIST[0].id;
}

function removeClientFromRoom(client: ClientSession): void {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;

  room.clients.delete(client.id);
  if (room.phase === 'lobby') {
    const wasHost = room.players.get(client.id)?.isHost ?? false;
    room.players.delete(client.id);
    if (wasHost) {
      const nextHost = Array.from(room.players.values())[0];
      if (nextHost) nextHost.isHost = true;
    }
    if (room.clients.size === 0) {
      rooms.delete(room.code);
    } else {
      broadcastLobby(room);
    }
  } else {
    if (room.match) {
      room.match.convertPlayerToBot(client.id);
    }
    if (room.clients.size === 0) {
      room.emptySince = Date.now();
    }
  }
}

function startMatch(room: GameRoom): void {
  if (room.phase === 'playing') return;
  room.phase = 'playing';
  room.countdown = null;
  room.match = new MobaMatch(Array.from(room.players.values()), room.teamSize);
  broadcastLobby(room);
  const snap = room.match.consumeSnapshot();
  for (const cid of room.clients) {
    const c = clients.get(cid);
    if (c) {
      sendToClient(c, { type: 'match_state', snapshot: snap, myPlayerId: c.id });
    }
  }
}

function createRoom(client: ClientSession, playerName: string, teamSize: 3 | 5): GameRoom {
  removeClientFromRoom(client);
  const cleanName = playerName.trim().slice(0, 16) || `Hero ${nextClientSeq}`;
  client.name = cleanName;
  const code = generateRoomCode();
  const room: GameRoom = {
    code,
    phase: 'lobby',
    teamSize,
    players: new Map(),
    clients: new Set([client.id]),
    match: null,
    countdown: null,
    emptySince: null,
  };
  room.players.set(client.id, {
    id: client.id,
    name: cleanName,
    team: 'blue',
    heroId: 'kaelen',
    ready: false,
    isBot: false,
    isHost: true,
  });
  rooms.set(code, room);
  client.roomCode = code;
  broadcastLobby(room);
  return room;
}

function joinRoom(client: ClientSession, code: string, playerName: string): void {
  const normalized = code.trim().toUpperCase();
  const room = rooms.get(normalized);
  if (!room) {
    sendToClient(client, { type: 'error', message: `Room "${normalized}" not found.` });
    return;
  }
  if (room.phase !== 'lobby') {
    sendToClient(client, { type: 'error', message: 'That match has already started. Try another room or Quick Match.' });
    return;
  }
  if (room.clients.size >= room.teamSize * 2) {
    sendToClient(client, { type: 'error', message: 'That room is currently full.' });
    return;
  }

  removeClientFromRoom(client);
  const cleanName = playerName.trim().slice(0, 16) || `Hero ${nextClientSeq}`;
  client.name = cleanName;
  const team = pickBalancedTeam(room);
  const heroId = pickUnusedHero(room, team);
  room.clients.add(client.id);
  room.emptySince = null;
  room.players.set(client.id, {
    id: client.id,
    name: cleanName,
    team,
    heroId,
    ready: false,
    isBot: false,
    isHost: room.players.size === 0,
  });
  client.roomCode = room.code;
  broadcastLobby(room);
}

function handleMessage(client: ClientSession, raw: string): void {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(raw) as ClientMessage;
  } catch {
    return;
  }

  if (msg.type === 'ping') {
    sendToClient(client, { type: 'pong', ts: msg.ts });
    return;
  }

  if (msg.type === 'list_rooms') {
    sendToClient(client, { type: 'rooms_list', rooms: getPublicRooms(), onlineCount: clients.size });
    return;
  }

  if (msg.type === 'quick_match') {
    // Look for an open lobby room waiting for players
    const openRoom = Array.from(rooms.values()).find(
      (r) => r.phase === 'lobby' && r.clients.size < r.teamSize * 2,
    );
    if (openRoom) {
      joinRoom(client, openRoom.code, msg.playerName);
    } else {
      createRoom(client, msg.playerName, 3);
    }
    return;
  }

  if (msg.type === 'create_room') {
    const size = msg.teamSize === 5 ? 5 : 3;
    createRoom(client, msg.playerName, size);
    return;
  }

  if (msg.type === 'join_room') {
    joinRoom(client, msg.code, msg.playerName);
    return;
  }

  if (msg.type === 'leave_room') {
    removeClientFromRoom(client);
    sendToClient(client, { type: 'rooms_list', rooms: getPublicRooms(), onlineCount: clients.size });
    return;
  }

  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  if (!room) return;

  if (room.phase === 'lobby') {
    const lp = room.players.get(client.id);
    if (!lp) return;

    if (msg.type === 'lobby_select_hero') {
      if (HERO_LIST.some((h) => h.id === msg.heroId)) {
        lp.heroId = msg.heroId;
        broadcastLobby(room);
      }
      return;
    }

    if (msg.type === 'lobby_switch_team') {
      const targetTeam: Team = msg.team === 'red' ? 'red' : 'blue';
      const count = Array.from(room.players.values()).filter((p) => p.team === targetTeam).length;
      if (count < room.teamSize) {
        lp.team = targetTeam;
        broadcastLobby(room);
      }
      return;
    }

    if (msg.type === 'lobby_toggle_ready') {
      lp.ready = !lp.ready;
      const allReady = Array.from(room.players.values()).every((p) => p.ready);
      if (allReady && room.players.size >= 2) {
        room.countdown = 3;
      } else {
        room.countdown = null;
      }
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'lobby_start_match') {
      if (lp.isHost) {
        startMatch(room);
      }
      return;
    }
  }

  if (msg.type === 'rematch' && room.phase === 'ended') {
    room.phase = 'lobby';
    room.match = null;
    room.countdown = null;
    for (const p of room.players.values()) {
      p.ready = false;
    }
    broadcastLobby(room);
    return;
  }

  if (room.phase === 'playing' && room.match) {
    if (msg.type === 'input_move') {
      room.match.setMoveInput(client.id, Number(msg.dx) || 0, Number(msg.dy) || 0);
    } else if (msg.type === 'input_attack') {
      room.match.queueAttack(client.id, msg.targetMode ?? 'auto');
    } else if (msg.type === 'input_skill') {
      room.match.castSkill(client.id, msg.skill, Number(msg.angle) || 0, Number(msg.distRatio) || 0.7, msg.autoAim);
    } else if (msg.type === 'input_spell') {
      room.match.castBattleSpell(client.id, msg.spell, msg.angle);
    } else if (msg.type === 'buy_item') {
      room.match.buyItem(client.id, msg.itemId);
    }
  }
}

// 20Hz authoritative game loop
const TICK_MS = 50;
let lastTickAt = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - lastTickAt) / 1000, 0.08);
  lastTickAt = now;

  for (const [code, room] of rooms.entries()) {
    if (room.emptySince && now - room.emptySince > 15000) {
      rooms.delete(code);
      continue;
    }

    if (room.phase === 'lobby' && room.countdown !== null) {
      room.countdown -= dt;
      if (room.countdown <= 0) {
        startMatch(room);
      }
    }

    if (room.phase === 'playing' && room.match) {
      room.match.step(dt);
      const snap = room.match.consumeSnapshot();
      if (room.match.phase === 'ended') {
        room.phase = 'ended';
      }
      for (const cid of room.clients) {
        const c = clients.get(cid);
        if (c) {
          sendToClient(c, { type: 'match_state', snapshot: snap, myPlayerId: c.id });
        }
      }
    }
  }
}, TICK_MS);

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const id = `p_${nextClientSeq++}_${Math.random().toString(36).slice(2, 6)}`;
    const session: ClientSession = {
      id,
      ws,
      name: `Hero ${nextClientSeq}`,
      roomCode: null,
    };
    clients.set(id, session);
    sendToClient(session, { type: 'connected', playerId: id, onlineCount: clients.size });
    sendToClient(session, { type: 'rooms_list', rooms: getPublicRooms(), onlineCount: clients.size });

    ws.on('message', (data) => {
      handleMessage(session, data.toString());
    });

    ws.on('close', () => {
      removeClientFromRoom(session);
      clients.delete(id);
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, online: clients.size, rooms: rooms.size });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aether Legends multiplayer server listening on http://localhost:${PORT}`);
  });
}

startServer();
