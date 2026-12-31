import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  formatTimezoneCity,
  getMidnight2027Timestamp,
  sanitizeDisplayName,
  sanitizeRoomId,
  sanitizeWishText,
} from './src/shared/countdown';
import type {
  ClientMessage,
  Participant,
  ParticipantSlot,
  RoomState,
  ServerMessage,
  Wish,
} from './src/shared/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');
const MAX_ROOMS = 500;
const MAX_WISHES_PER_ROOM = 80;
const MAX_PARTICIPANTS_TRACKED = 6;

const SLOT_COLORS: Record<ParticipantSlot, string> = {
  primary: '#E6C687',
  partner: '#D89A8A',
};

interface SocketMeta {
  ws: WebSocket;
  roomId: string | null;
  clientId: string | null;
  isAlive: boolean;
}

const rooms = new Map<string, RoomState>();
const roomSockets = new Map<string, Set<SocketMeta>>();

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function loadRoomsFromDisk(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as RoomState[];
    if (!Array.isArray(parsed)) return;
    for (const room of parsed) {
      if (!room || typeof room.roomId !== 'string') continue;
      const sanitizedParticipants = Array.isArray(room.participants)
        ? room.participants.map((p) => ({ ...p, connected: false }))
        : [];
      rooms.set(room.roomId, {
        ...room,
        participants: sanitizedParticipants,
        wishes: Array.isArray(room.wishes) ? room.wishes.slice(0, MAX_WISHES_PER_ROOM) : [],
      });
    }
  } catch (err) {
    console.warn('Could not load persisted rooms:', err);
  }
}

function schedulePersist(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const snapshot = Array.from(rooms.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_ROOMS);
      fs.writeFileSync(DATA_FILE, JSON.stringify(snapshot), 'utf-8');
    } catch (err) {
      console.warn('Could not persist rooms:', err);
    }
  }, 500);
}

function getOrCreateRoom(roomId: string, creatorTimezone?: string): RoomState {
  const existing = rooms.get(roomId);
  if (existing) return existing;

  const tz = sanitizeTimezone(creatorTimezone);
  const now = Date.now();
  const room: RoomState = {
    roomId,
    title: 'Together into 2027',
    targetTimestamp: getMidnight2027Timestamp(tz),
    targetTimezone: tz,
    targetLabel: `${formatTimezoneCity(tz)} Midnight`,
    targetMode: 'real',
    confettiCount: 0,
    toastCount: 0,
    participants: [],
    wishes: [],
    createdAt: now,
    updatedAt: now,
  };
  rooms.set(roomId, room);
  schedulePersist();
  return room;
}

function sanitizeTimezone(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return 'UTC';
  const candidate = raw.trim().slice(0, 64);
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(roomId: string, msg: ServerMessage): void {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return;
  const serialized = JSON.stringify(msg);
  for (const meta of sockets) {
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(serialized);
    }
  }
}

function attachSocketToRoom(meta: SocketMeta, roomId: string): void {
  if (meta.roomId && meta.roomId !== roomId) {
    detachSocketFromRoom(meta);
  }
  meta.roomId = roomId;
  let set = roomSockets.get(roomId);
  if (!set) {
    set = new Set();
    roomSockets.set(roomId, set);
  }
  set.add(meta);
}

function detachSocketFromRoom(meta: SocketMeta): void {
  const { roomId, clientId } = meta;
  if (!roomId) return;
  const set = roomSockets.get(roomId);
  if (set) {
    set.delete(meta);
    if (set.size === 0) {
      roomSockets.delete(roomId);
    }
  }

  if (clientId) {
    const room = rooms.get(roomId);
    if (room) {
      // Only mark disconnected if no other socket shares this exact clientId
      const stillConnected = Array.from(roomSockets.get(roomId) ?? []).some(
        (m) => m.clientId === clientId,
      );
      if (!stillConnected) {
        const participant = room.participants.find((p) => p.clientId === clientId);
        if (participant) {
          participant.connected = false;
          participant.lastSeenAt = Date.now();
          room.updatedAt = Date.now();
          schedulePersist();
          broadcast(roomId, {
            type: 'participant:updated',
            participants: room.participants,
          });
        }
      }
    }
  }

  meta.roomId = null;
  meta.clientId = null;
}

function pickParticipantSlot(room: RoomState): ParticipantSlot {
  const connectedPrimary = room.participants.some(
    (p) => p.slot === 'primary' && p.connected,
  );
  if (!connectedPrimary) return 'primary';
  return 'partner';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function pickRoomSummary(room: RoomState) {
  return {
    title: room.title,
    targetTimestamp: room.targetTimestamp,
    targetTimezone: room.targetTimezone,
    targetLabel: room.targetLabel,
    targetMode: room.targetMode,
    previewStartedAt: room.previewStartedAt,
    confettiCount: room.confettiCount,
    toastCount: room.toastCount,
    celebratedAt: room.celebratedAt,
    updatedAt: room.updatedAt,
  };
}

function handleClientMessage(meta: SocketMeta, rawText: string): void {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(rawText) as ClientMessage;
  } catch {
    sendJson(meta.ws, { type: 'error', message: 'Invalid message payload.' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'time:ping') {
    const clientSendTime = Number(msg.clientSendTime);
    if (!Number.isFinite(clientSendTime)) return;
    sendJson(meta.ws, {
      type: 'time:pong',
      clientSendTime,
      serverTime: Date.now(),
    });
    return;
  }

  if (msg.type === 'room:join') {
    const roomId = sanitizeRoomId(msg.roomId);
    if (!roomId) {
      sendJson(meta.ws, { type: 'error', message: 'Invalid room code.' });
      return;
    }

    const clientId = String(msg.clientId ?? '').trim().slice(0, 64);
    if (!clientId) {
      sendJson(meta.ws, { type: 'error', message: 'Missing participant identifier.' });
      return;
    }

    const timezone = sanitizeTimezone(msg.timezone);
    const room = getOrCreateRoom(roomId, timezone);
    const now = Date.now();

    attachSocketToRoom(meta, roomId);
    meta.clientId = clientId;

    let participant = room.participants.find((p) => p.clientId === clientId);
    if (participant) {
      participant.connected = true;
      participant.timezone = timezone;
      participant.lastSeenAt = now;
      const incomingName = sanitizeDisplayName(msg.name, '');
      if (incomingName) {
        participant.name = incomingName;
      }
    } else {
      const slot = pickParticipantSlot(room);
      const defaultName = slot === 'primary' ? 'Host' : 'Partner';
      participant = {
        clientId,
        name: sanitizeDisplayName(msg.name, defaultName),
        slot,
        timezone,
        color: SLOT_COLORS[slot],
        connected: true,
        joinedAt: now,
        lastSeenAt: now,
      };
      // Keep connected participants plus most recent disconnected up to cap
      if (room.participants.length >= MAX_PARTICIPANTS_TRACKED) {
        const dropIdx = room.participants.findIndex((p) => !p.connected);
        if (dropIdx >= 0) {
          room.participants.splice(dropIdx, 1);
        }
      }
      room.participants.push(participant);
    }

    room.updatedAt = now;
    schedulePersist();

    sendJson(meta.ws, {
      type: 'room:state',
      room,
      serverNow: now,
      yourSlot: participant.slot,
    });

    broadcast(roomId, {
      type: 'participant:updated',
      participants: room.participants,
    });
    return;
  }

  // All remaining events require joining a room first
  if (!meta.roomId || !meta.clientId) return;
  const room = rooms.get(meta.roomId);
  if (!room) return;
  const actor = room.participants.find((p) => p.clientId === meta.clientId);
  if (!actor) return;

  const now = Date.now();

  switch (msg.type) {
    case 'participant:rename': {
      const fallback = actor.slot === 'primary' ? 'Host' : 'Partner';
      const nextName = sanitizeDisplayName(msg.name, fallback);
      actor.name = nextName;
      actor.lastSeenAt = now;
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'participant:updated',
        participants: room.participants,
      });
      break;
    }

    case 'room:update-title': {
      const nextTitle = String(msg.title ?? '').trim().replace(/\s+/g, ' ').slice(0, 48);
      if (!nextTitle) return;
      room.title = nextTitle;
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'room:updated',
        room: pickRoomSummary(room),
        serverNow: now,
      });
      break;
    }

    case 'room:set-target': {
      const tz = sanitizeTimezone(msg.timezone);
      const isValidCustom =
        Number.isFinite(msg.targetTimestamp) && msg.targetTimestamp > now - 3600_000;
      const targetTimestamp = isValidCustom
        ? Number(msg.targetTimestamp)
        : getMidnight2027Timestamp(tz);
      const label =
        String(msg.label ?? '').trim().slice(0, 48) ||
        `${formatTimezoneCity(tz)} Midnight`;

      room.targetTimezone = tz;
      room.targetLabel = label;
      room.targetTimestamp = targetTimestamp;
      room.targetMode = msg.targetMode === 'preview' ? 'preview' : 'real';
      room.previewStartedAt = room.targetMode === 'preview' ? now : undefined;
      room.celebratedAt = undefined;
      room.updatedAt = now;
      schedulePersist();

      broadcast(room.roomId, {
        type: 'room:updated',
        room: pickRoomSummary(room),
        serverNow: now,
      });
      break;
    }

    case 'room:start-preview': {
      const seconds = Math.min(60, Math.max(5, Math.floor(Number(msg.seconds) || 10)));
      room.targetMode = 'preview';
      room.previewStartedAt = now;
      room.targetTimestamp = now + seconds * 1000;
      room.targetLabel = `${seconds}-Second Rehearsal`;
      room.celebratedAt = undefined;
      room.updatedAt = now;
      schedulePersist();

      broadcast(room.roomId, {
        type: 'room:updated',
        room: pickRoomSummary(room),
        serverNow: now,
      });
      break;
    }

    case 'room:reset-real': {
      room.targetMode = 'real';
      room.previewStartedAt = undefined;
      room.targetTimestamp = getMidnight2027Timestamp(room.targetTimezone);
      room.targetLabel = `${formatTimezoneCity(room.targetTimezone)} Midnight`;
      room.celebratedAt = undefined;
      room.updatedAt = now;
      schedulePersist();

      broadcast(room.roomId, {
        type: 'room:updated',
        room: pickRoomSummary(room),
        serverNow: now,
      });
      break;
    }

    case 'confetti:trigger': {
      room.confettiCount += 1;
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'confetti:burst',
        confettiCount: room.confettiCount,
        burst: {
          id: makeId('burst'),
          seed: Math.floor(Math.random() * 1_000_000),
          triggeredById: actor.clientId,
          triggeredByName: actor.name,
          intensity: msg.intensity === 'finale' ? 'finale' : 'standard',
          timestamp: now,
        },
      });
      break;
    }

    case 'toast:send': {
      const message = String(msg.message ?? 'Cheers to 2027').trim().slice(0, 80);
      room.toastCount += 1;
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'toast:cheer',
        toastCount: room.toastCount,
        toast: {
          id: makeId('toast'),
          triggeredById: actor.clientId,
          triggeredByName: actor.name,
          message: message || 'Cheers to 2027',
          timestamp: now,
        },
      });
      break;
    }

    case 'wish:create': {
      const wishId = String(msg.id ?? '').trim().slice(0, 64) || makeId('wish');
      // Idempotency guard against duplicate reconnect deliveries
      if (room.wishes.some((w) => w.id === wishId)) return;

      const text = sanitizeWishText(msg.text);
      if (!text) return;

      const wish: Wish = {
        id: wishId,
        authorId: actor.clientId,
        authorName: actor.name,
        authorColor: actor.color,
        text,
        createdAt: now,
      };
      room.wishes.unshift(wish);
      if (room.wishes.length > MAX_WISHES_PER_ROOM) {
        room.wishes = room.wishes.slice(0, MAX_WISHES_PER_ROOM);
      }
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'wish:created',
        wish,
      });
      break;
    }

    case 'wish:delete': {
      const wishId = String(msg.wishId ?? '').trim();
      const idx = room.wishes.findIndex((w) => w.id === wishId);
      if (idx < 0) return;
      // Only allow authors to delete their own wish
      if (room.wishes[idx].authorId !== actor.clientId) return;
      room.wishes.splice(idx, 1);
      room.updatedAt = now;
      schedulePersist();
      broadcast(room.roomId, {
        type: 'wish:deleted',
        wishId,
      });
      break;
    }

    default:
      break;
  }
}

async function startServer(): Promise<void> {
  loadRoomsFromDisk();

  const app = express();
  app.use(express.json());

  app.get('/api/time', (_req, res) => {
    res.json({ serverNow: Date.now() });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({
      roomId: room.roomId,
      title: room.title,
      targetTimestamp: room.targetTimestamp,
      targetTimezone: room.targetTimezone,
      targetLabel: room.targetLabel,
      targetMode: room.targetMode,
      activeCount: room.participants.filter((p) => p.connected).length,
      serverNow: Date.now(),
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const server = http.createServer(app);

  // Attach WebSocket server to the same HTTP server on /ws
  const wss = new WebSocketServer({ server, path: '/ws' });
  const allMetas = new Set<SocketMeta>();

  wss.on('connection', (ws) => {
    const meta: SocketMeta = {
      ws,
      roomId: null,
      clientId: null,
      isAlive: true,
    };
    allMetas.add(meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (data) => {
      handleClientMessage(meta, data.toString());
    });

    ws.on('close', () => {
      allMetas.delete(meta);
      detachSocketFromRoom(meta);
    });

    ws.on('error', () => {
      allMetas.delete(meta);
      detachSocketFromRoom(meta);
    });
  });

  const heartbeat = setInterval(() => {
    for (const meta of allMetas) {
      if (!meta.isAlive) {
        meta.ws.terminate();
        allMetas.delete(meta);
        detachSocketFromRoom(meta);
        continue;
      }
      meta.isAlive = false;
      meta.ws.ping();
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Midnight 2027 server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
