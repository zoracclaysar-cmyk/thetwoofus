import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_TARGET_LABEL,
  DEFAULT_TIMEZONE,
  estimateClockOffset,
  formatTimezoneCity,
  getMidnight2027Timestamp,
  pickBestClockOffset,
  sanitizeDisplayName,
} from '../shared/countdown';
import type {
  ClientMessage,
  ConfettiBurstEvent,
  ParticipantSlot,
  RoomState,
  ServerMessage,
  TargetMode,
  ToastCheerEvent,
} from '../shared/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

const CLIENT_ID_KEY = 'midnight2027_client_id';
const SAVED_NAME_KEY = 'midnight2027_display_name';

function getOrCreateClientId(): string {
  try {
    const existing = window.sessionStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const next = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    window.sessionStorage.setItem(CLIENT_ID_KEY, next);
    return next;
  } catch {
    return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }
}

function getSavedName(): string {
  try {
    return window.localStorage.getItem(SAVED_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveDisplayName(name: string): void {
  try {
    window.localStorage.setItem(SAVED_NAME_KEY, name);
  } catch {
    // Ignore storage errors
  }
}

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

interface UseRoomSyncOptions {
  roomId: string;
  onConfettiBurst: (burst: ConfettiBurstEvent) => void;
  onToastCheer: (toast: ToastCheerEvent) => void;
}

function createInitialLocalRoom(roomId: string): RoomState {
  const now = Date.now();
  return {
    roomId,
    title: 'Together into 2027',
    targetTimestamp: getMidnight2027Timestamp(DEFAULT_TIMEZONE),
    targetTimezone: DEFAULT_TIMEZONE,
    targetLabel: DEFAULT_TARGET_LABEL,
    targetMode: 'real',
    confettiCount: 0,
    toastCount: 0,
    participants: [],
    wishes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function useRoomSync({
  roomId,
  onConfettiBurst,
  onToastCheer,
}: UseRoomSyncOptions) {
  const [room, setRoom] = useState<RoomState | null>(() => createInitialLocalRoom(roomId));
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [yourSlot, setYourSlot] = useState<ParticipantSlot>('primary');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const clientIdRef = useRef<string>(getOrCreateClientId());
  const browserTimezoneRef = useRef<string>(getBrowserTimezone());
  const wsRef = useRef<WebSocket | null>(null);
  const samplesRef = useRef<Array<{ offsetMs: number; rttMs: number }>>([]);
  const onConfettiRef = useRef(onConfettiBurst);
  const onToastRef = useRef(onToastCheer);
  const offsetRef = useRef(0);

  onConfettiRef.current = onConfettiBurst;
  onToastRef.current = onToastCheer;

  const send = useCallback((msg: ClientMessage) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const getServerNow = useCallback(() => {
    return Date.now() + offsetRef.current;
  }, []);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let burstPingTimers: Array<ReturnType<typeof setTimeout>> = [];
    let attempt = 0;

    const clearTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      burstPingTimers.forEach(clearTimeout);
      burstPingTimers = [];
    };

    const sendPing = (ws: WebSocket) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'time:ping', clientSendTime: Date.now() }));
      }
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setStatus('connected');
        setErrorMessage(null);

        const joinMsg: ClientMessage = {
          type: 'room:join',
          roomId,
          clientId: clientIdRef.current,
          name: getSavedName(),
          timezone: browserTimezoneRef.current,
        };
        ws.send(JSON.stringify(joinMsg));

        // Take 3 quick RTT samples for tight two-device clock synchronization
        sendPing(ws);
        burstPingTimers.push(setTimeout(() => sendPing(ws), 350));
        burstPingTimers.push(setTimeout(() => sendPing(ws), 850));

        pingTimer = setInterval(() => sendPing(ws), 20_000);
      });

      ws.addEventListener('message', (event) => {
        if (disposed) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'time:pong': {
            const receiveTime = Date.now();
            const sample = estimateClockOffset(
              msg.clientSendTime,
              msg.serverTime,
              receiveTime,
            );
            samplesRef.current = [...samplesRef.current.slice(-7), sample];
            const bestOffset = pickBestClockOffset(samplesRef.current);
            offsetRef.current = bestOffset;
            setClockOffsetMs(Math.round(bestOffset));
            setRttMs(Math.round(sample.rttMs));
            break;
          }

          case 'room:state': {
            setRoom(msg.room);
            setYourSlot(msg.yourSlot);
            // Seed initial offset if no ping sample arrived yet
            if (samplesRef.current.length === 0) {
              const approx = msg.serverNow - Date.now();
              offsetRef.current = approx;
              setClockOffsetMs(Math.round(approx));
            }
            break;
          }

          case 'participant:updated': {
            setRoom((prev) =>
              prev ? { ...prev, participants: msg.participants } : prev,
            );
            break;
          }

          case 'room:updated': {
            setRoom((prev) => (prev ? { ...prev, ...msg.room } : prev));
            break;
          }

          case 'confetti:burst': {
            setRoom((prev) =>
              prev ? { ...prev, confettiCount: msg.confettiCount } : prev,
            );
            onConfettiRef.current(msg.burst);
            break;
          }

          case 'toast:cheer': {
            setRoom((prev) =>
              prev ? { ...prev, toastCount: msg.toastCount } : prev,
            );
            onToastRef.current(msg.toast);
            break;
          }

          case 'wish:created': {
            setRoom((prev) => {
              if (!prev) return prev;
              if (prev.wishes.some((w) => w.id === msg.wish.id)) return prev;
              return { ...prev, wishes: [msg.wish, ...prev.wishes] };
            });
            break;
          }

          case 'wish:deleted': {
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                wishes: prev.wishes.filter((w) => w.id !== msg.wishId),
              };
            });
            break;
          }

          case 'error': {
            setErrorMessage(msg.message);
            break;
          }
        }
      });

      ws.addEventListener('close', () => {
        clearTimers();
        if (disposed) return;
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(5000, 600 * Math.pow(1.6, attempt));
        reconnectTimer = setTimeout(connect, delay);
      });

      ws.addEventListener('error', () => {
        ws.close();
      });
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomId]);

  const renameSelf = useCallback(
    (rawName: string) => {
      const cleaned = sanitizeDisplayName(rawName, '');
      if (!cleaned) return;
      saveDisplayName(cleaned);
      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          participants: prev.participants.map((p) =>
            p.clientId === clientIdRef.current ? { ...p, name: cleaned } : p,
          ),
        };
      });
      send({ type: 'participant:rename', name: cleaned });
    },
    [send],
  );

  const updateRoomTitle = useCallback(
    (title: string) => {
      const cleaned = title.trim().replace(/\s+/g, ' ').slice(0, 48);
      if (!cleaned) return;
      const sent = send({ type: 'room:update-title', title: cleaned });
      if (!sent) {
        setRoom((prev) =>
          prev ? { ...prev, title: cleaned, updatedAt: Date.now() } : prev,
        );
      }
    },
    [send],
  );

  const setTarget = useCallback(
    (timezone: string, label: string, targetTimestamp: number, targetMode: TargetMode = 'real') => {
      const sent = send({
        type: 'room:set-target',
        timezone,
        label,
        targetTimestamp,
        targetMode,
      });
      if (!sent) {
        const now = Date.now();
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                targetTimezone: timezone,
                targetLabel: label,
                targetTimestamp,
                targetMode,
                previewStartedAt: targetMode === 'preview' ? now : undefined,
                updatedAt: now,
              }
            : prev,
        );
      }
    },
    [send],
  );

  const startPreview = useCallback(
    (seconds = 10) => {
      const sent = send({ type: 'room:start-preview', seconds });
      if (!sent) {
        const now = Date.now();
        const clamped = Math.min(60, Math.max(5, Math.floor(seconds || 10)));
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                targetMode: 'preview',
                previewStartedAt: now,
                targetTimestamp: now + clamped * 1000,
                targetLabel: `${clamped}-Second Rehearsal`,
                celebratedAt: undefined,
                updatedAt: now,
              }
            : prev,
        );
      }
    },
    [send],
  );

  const resetToReal = useCallback(() => {
    const sent = send({ type: 'room:reset-real' });
    if (!sent) {
      const now = Date.now();
      setRoom((prev) => {
        if (!prev) return prev;
        const tz = prev.targetTimezone || DEFAULT_TIMEZONE;
        return {
          ...prev,
          targetMode: 'real',
          previewStartedAt: undefined,
          targetTimestamp: getMidnight2027Timestamp(tz),
          targetLabel: `${formatTimezoneCity(tz)} Midnight`,
          celebratedAt: undefined,
          updatedAt: now,
        };
      });
    }
  }, [send]);

  const triggerConfetti = useCallback(
    (intensity: 'standard' | 'finale' = 'standard') => {
      const sent = send({ type: 'confetti:trigger', intensity });
      if (!sent) {
        const now = Date.now();
        setRoom((prev) =>
          prev ? { ...prev, confettiCount: prev.confettiCount + 1, updatedAt: now } : prev,
        );
        onConfettiRef.current({
          id: `burst-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          seed: Math.floor(Math.random() * 1_000_000),
          triggeredById: clientIdRef.current,
          triggeredByName: sanitizeDisplayName(getSavedName(), 'You'),
          intensity,
          timestamp: now,
        });
      }
    },
    [send],
  );

  const sendToast = useCallback(
    (message = 'Cheers to 2027') => {
      const sent = send({ type: 'toast:send', message });
      if (!sent) {
        const now = Date.now();
        setRoom((prev) =>
          prev ? { ...prev, toastCount: prev.toastCount + 1, updatedAt: now } : prev,
        );
        onToastRef.current({
          id: `toast-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          triggeredById: clientIdRef.current,
          triggeredByName: sanitizeDisplayName(getSavedName(), 'You'),
          message,
          timestamp: now,
        });
      }
    },
    [send],
  );

  const createWish = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      const id = `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const sent = send({ type: 'wish:create', id, text: trimmed });
      if (!sent) {
        const now = Date.now();
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                wishes: [
                  {
                    id,
                    authorId: clientIdRef.current,
                    authorName: sanitizeDisplayName(getSavedName(), 'You'),
                    authorColor: '#E6C687',
                    text: trimmed,
                    createdAt: now,
                  },
                  ...prev.wishes,
                ],
                updatedAt: now,
              }
            : prev,
        );
      }
      return true;
    },
    [send],
  );

  const deleteWish = useCallback(
    (wishId: string) => {
      const sent = send({ type: 'wish:delete', wishId });
      if (!sent) {
        setRoom((prev) =>
          prev
            ? { ...prev, wishes: prev.wishes.filter((w) => w.id !== wishId) }
            : prev,
        );
      }
    },
    [send],
  );

  return {
    room,
    status,
    yourSlot,
    clientId: clientIdRef.current,
    browserTimezone: browserTimezoneRef.current,
    clockOffsetMs,
    rttMs,
    errorMessage,
    getServerNow,
    renameSelf,
    updateRoomTitle,
    setTarget,
    startPreview,
    resetToReal,
    triggerConfetti,
    sendToast,
    createWish,
    deleteWish,
  };
}
