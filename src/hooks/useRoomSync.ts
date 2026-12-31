import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_TARGET_LABEL,
  DEFAULT_TIMEZONE,
  estimateClockOffset,
  formatTimezoneCity,
  getMidnight2027Timestamp,
  pickBestClockOffset,
  sanitizeDisplayName,
  sanitizeWishText,
} from '../shared/countdown';
import type {
  ConfettiBurstEvent,
  Participant,
  ParticipantSlot,
  RoomState,
  TargetMode,
  ToastCheerEvent,
  Wish,
} from '../shared/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

const CLIENT_ID_KEY = 'midnight2027_client_id';
const SAVED_NAME_KEY = 'midnight2027_display_name';
const PRESENCE_STALE_MS = 90_000;
const HEARTBEAT_INTERVAL_MS = 30_000;

const SLOT_COLORS: Record<ParticipantSlot, string> = {
  primary: '#E6C687',
  partner: '#D89A8A',
};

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
    // Ignore storage restrictions
  }
}

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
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

interface RoomDocData {
  roomId: string;
  title: string;
  targetTimestamp: number;
  targetTimezone: string;
  targetLabel: string;
  targetMode: TargetMode;
  previewStartedAt?: number | null;
  confettiCount: number;
  toastCount: number;
  lastConfetti?: ConfettiBurstEvent | null;
  lastToast?: ToastCheerEvent | null;
  createdAt: number;
  updatedAt: number;
}

interface UseRoomSyncOptions {
  roomId: string;
  onConfettiBurst: (burst: ConfettiBurstEvent) => void;
  onToastCheer: (toast: ToastCheerEvent) => void;
}

function reportErrorSilently(error: unknown, operation: OperationType, path: string): void {
  try {
    handleFirestoreError(error, operation, path);
  } catch {
    // Error details logged inside handleFirestoreError without crashing the UI
  }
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
  const onConfettiRef = useRef(onConfettiBurst);
  const onToastRef = useRef(onToastCheer);
  const offsetRef = useRef(0);
  const samplesRef = useRef<Array<{ offsetMs: number; rttMs: number }>>([]);
  const lastConfettiIdRef = useRef<string | null>(null);
  const lastToastIdRef = useRef<string | null>(null);
  const initialRoomSnapshotRef = useRef(true);
  const myParticipantRef = useRef<Participant | null>(null);

  onConfettiRef.current = onConfettiBurst;
  onToastRef.current = onToastCheer;

  const getServerNow = useCallback(() => Date.now() + offsetRef.current, []);

  // Measure network clock offset via /api/time first, then same-origin HTTP Date header
  // so synchronization works identically on Cloud Run, Vercel static hosting, and localhost.
  useEffect(() => {
    let cancelled = false;

    const syncClockOnce = async () => {
      try {
        const sendTime = Date.now();
        const apiRes = await fetch('/api/time', { cache: 'no-store' });
        if (apiRes.ok) {
          const data = (await apiRes.json()) as { serverNow?: number };
          const receiveTime = Date.now();
          if (typeof data.serverNow === 'number' && Number.isFinite(data.serverNow)) {
            const sample = estimateClockOffset(sendTime, data.serverNow, receiveTime);
            samplesRef.current = [...samplesRef.current.slice(-5), sample];
            const best = pickBestClockOffset(samplesRef.current);
            if (!cancelled) {
              offsetRef.current = best;
              setClockOffsetMs(Math.round(best));
              setRttMs(Math.round(sample.rttMs));
            }
            return;
          }
        }
      } catch {
        // Fallback to same-origin HEAD Date header below
      }

      try {
        const sendTime = Date.now();
        const headRes = await fetch(`${window.location.origin}/?sync=${sendTime}`, {
          method: 'HEAD',
          cache: 'no-store',
        });
        const receiveTime = Date.now();
        const dateHeader = headRes.headers.get('date');
        if (dateHeader) {
          const serverMs = Date.parse(dateHeader);
          if (Number.isFinite(serverMs)) {
            // HTTP Date headers have 1-second resolution; midpoint estimate adds 500ms
            const sample = estimateClockOffset(sendTime, serverMs + 500, receiveTime);
            if (!cancelled) {
              // Only apply offset if device clock is meaningfully skewed (> 1.5s)
              const adjusted = Math.abs(sample.offsetMs) > 1500 ? sample.offsetMs : 0;
              offsetRef.current = adjusted;
              setClockOffsetMs(Math.round(adjusted));
              setRttMs(Math.round(sample.rttMs));
            }
          }
        }
      } catch {
        // Use device clock if offline
      }
    };

    void syncClockOnce();
    const timer = window.setInterval(() => void syncClockOnce(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [roomId]);

  // Real-time Cloud Firestore room sync (works on Vercel, Cloud Run, mobile LTE/Wi-Fi, localhost)
  useEffect(() => {
    let disposed = false;
    initialRoomSnapshotRef.current = true;
    lastConfettiIdRef.current = null;
    lastToastIdRef.current = null;

    const roomPath = `rooms/${roomId}`;
    const participantsPath = `rooms/${roomId}/participants`;
    const wishesPath = `rooms/${roomId}/wishes`;

    const roomRef = doc(db, 'rooms', roomId);
    const participantsCol = collection(db, 'rooms', roomId, 'participants');
    const wishesCol = collection(db, 'rooms', roomId, 'wishes');
    const clientId = clientIdRef.current;
    const myParticipantRefDoc = doc(db, 'rooms', roomId, 'participants', clientId);

    let unsubRoom: (() => void) | null = null;
    let unsubParticipants: (() => void) | null = null;
    let unsubWishes: (() => void) | null = null;
    let heartbeatTimer: number | null = null;

    const attachListeners = () => {
      if (disposed) return;

      unsubRoom = onSnapshot(
        roomRef,
        (snap) => {
          if (disposed) return;
          if (!snap.exists()) return;
          const data = snap.data() as RoomDocData;

          setStatus('connected');
          setErrorMessage(null);

          setRoom((prev) => ({
            roomId: data.roomId,
            title: data.title,
            targetTimestamp: data.targetTimestamp,
            targetTimezone: data.targetTimezone,
            targetLabel: data.targetLabel,
            targetMode: data.targetMode,
            previewStartedAt: data.previewStartedAt ?? undefined,
            confettiCount: data.confettiCount ?? 0,
            toastCount: data.toastCount ?? 0,
            participants: prev?.participants ?? [],
            wishes: prev?.wishes ?? [],
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          }));

          // Trigger live confetti/toast animation only for NEW bursts arriving after initial load
          if (initialRoomSnapshotRef.current) {
            initialRoomSnapshotRef.current = false;
            lastConfettiIdRef.current = data.lastConfetti?.id ?? null;
            lastToastIdRef.current = data.lastToast?.id ?? null;
          } else {
            if (data.lastConfetti && data.lastConfetti.id !== lastConfettiIdRef.current) {
              lastConfettiIdRef.current = data.lastConfetti.id;
              onConfettiRef.current(data.lastConfetti);
            }
            if (data.lastToast && data.lastToast.id !== lastToastIdRef.current) {
              lastToastIdRef.current = data.lastToast.id;
              onToastRef.current(data.lastToast);
            }
          }
        },
        (error) => {
          reportErrorSilently(error, OperationType.GET, roomPath);
          if (!disposed) {
            setStatus('reconnecting');
            setErrorMessage('Could not sync room right now. Retrying...');
          }
        },
      );

      unsubParticipants = onSnapshot(
        query(participantsCol, limit(10)),
        (snap) => {
          if (disposed) return;
          const now = getServerNow();
          const list: Participant[] = snap.docs.map((d) => {
            const p = d.data() as Participant;
            const isRecent = now - (p.lastSeenAt ?? 0) < PRESENCE_STALE_MS;
            return {
              ...p,
              connected: Boolean(p.connected && (p.clientId === clientId || isRecent)),
            };
          });
          setRoom((prev) => (prev ? { ...prev, participants: list } : prev));
        },
        (error) => {
          reportErrorSilently(error, OperationType.LIST, participantsPath);
        },
      );

      unsubWishes = onSnapshot(
        query(wishesCol, orderBy('createdAt', 'desc'), limit(80)),
        (snap) => {
          if (disposed) return;
          const list: Wish[] = snap.docs.map((d) => d.data() as Wish);
          setRoom((prev) => (prev ? { ...prev, wishes: list } : prev));
        },
        (error) => {
          reportErrorSilently(error, OperationType.LIST, wishesPath);
        },
      );
    };

    const ensureRoomAndJoin = async () => {
      setStatus('connecting');
      const now = Date.now();

      try {
        const roomSnap = await getDoc(roomRef);
        if (disposed) return;

        if (!roomSnap.exists()) {
          const initialRoom: RoomDocData = {
            roomId,
            title: 'Together into 2027',
            targetTimestamp: getMidnight2027Timestamp(DEFAULT_TIMEZONE),
            targetTimezone: DEFAULT_TIMEZONE,
            targetLabel: DEFAULT_TARGET_LABEL,
            targetMode: 'real',
            confettiCount: 0,
            toastCount: 0,
            createdAt: now,
            updatedAt: now,
          };
          await setDoc(roomRef, initialRoom);
        }

        // Check existing participants to pick primary vs partner slot cleanly
        const participantsSnap = await getDocs(query(participantsCol, limit(10)));
        if (disposed) return;

        const existingMe = participantsSnap.docs
          .map((d) => d.data() as Participant)
          .find((p) => p.clientId === clientId);

        let slot: ParticipantSlot = existingMe?.slot ?? 'primary';
        if (!existingMe) {
          const activePrimary = participantsSnap.docs
            .map((d) => d.data() as Participant)
            .some(
              (p) =>
                p.slot === 'primary' &&
                p.connected &&
                now - (p.lastSeenAt ?? 0) < PRESENCE_STALE_MS,
            );
          slot = activePrimary ? 'partner' : 'primary';
        }

        const defaultName = slot === 'primary' ? 'Host' : 'Partner';
        const savedName = getSavedName();
        const resolvedName = sanitizeDisplayName(
          savedName || existingMe?.name,
          defaultName,
        );

        const me: Participant = {
          clientId,
          name: resolvedName,
          slot,
          timezone: browserTimezoneRef.current,
          color: existingMe?.color ?? SLOT_COLORS[slot],
          connected: true,
          joinedAt: existingMe?.joinedAt ?? now,
          lastSeenAt: now,
        };

        myParticipantRef.current = me;
        setYourSlot(slot);
        await setDoc(myParticipantRefDoc, me);

        if (disposed) return;
        attachListeners();

        // Low-frequency presence heartbeat (every 30s) keeps partner live status accurate
        heartbeatTimer = window.setInterval(() => {
          if (document.visibilityState === 'hidden') return;
          const ts = Date.now();
          updateDoc(myParticipantRefDoc, {
            connected: true,
            lastSeenAt: ts,
          }).catch(() => {
            // Silent retry next beat
          });
        }, HEARTBEAT_INTERVAL_MS);
      } catch (error) {
        reportErrorSilently(error, OperationType.WRITE, roomPath);
        if (!disposed) {
          setStatus('reconnecting');
          setErrorMessage('Unable to connect to the shared room.');
        }
      }
    };

    void ensureRoomAndJoin();

    const markAway = () => {
      updateDoc(myParticipantRefDoc, {
        connected: false,
        lastSeenAt: Date.now(),
      }).catch(() => {
        // Ignore on unload
      });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        updateDoc(myParticipantRefDoc, {
          connected: true,
          lastSeenAt: Date.now(),
        }).catch(() => {
          // Ignore transient failure
        });
      }
    };

    window.addEventListener('pagehide', markAway);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      window.removeEventListener('pagehide', markAway);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
      }
      unsubRoom?.();
      unsubParticipants?.();
      unsubWishes?.();
      markAway();
    };
  }, [roomId, getServerNow]);

  const renameSelf = useCallback(
    (rawName: string) => {
      const fallback = yourSlot === 'primary' ? 'Host' : 'Partner';
      const cleaned = sanitizeDisplayName(rawName, fallback);
      if (!cleaned) return;
      saveDisplayName(cleaned);
      if (myParticipantRef.current) {
        myParticipantRef.current = { ...myParticipantRef.current, name: cleaned };
      }
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.clientId === clientIdRef.current ? { ...p, name: cleaned } : p,
              ),
            }
          : prev,
      );
      const path = `rooms/${roomId}/participants/${clientIdRef.current}`;
      updateDoc(doc(db, 'rooms', roomId, 'participants', clientIdRef.current), {
        name: cleaned,
        lastSeenAt: Date.now(),
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, path));
    },
    [roomId, yourSlot],
  );

  const updateRoomTitle = useCallback(
    (title: string) => {
      const cleaned = title.trim().replace(/\s+/g, ' ').slice(0, 48);
      if (!cleaned) return;
      const now = Date.now();
      setRoom((prev) => (prev ? { ...prev, title: cleaned, updatedAt: now } : prev));
      updateDoc(doc(db, 'rooms', roomId), {
        title: cleaned,
        updatedAt: now,
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
    },
    [roomId],
  );

  const setTarget = useCallback(
    (
      timezone: string,
      label: string,
      targetTimestamp: number,
      targetMode: TargetMode = 'real',
    ) => {
      const now = Date.now();
      const previewStartedAt = targetMode === 'preview' ? now : undefined;
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              targetTimezone: timezone,
              targetLabel: label,
              targetTimestamp,
              targetMode,
              previewStartedAt,
              updatedAt: now,
            }
          : prev,
      );
      updateDoc(doc(db, 'rooms', roomId), {
        targetTimezone: timezone,
        targetLabel: label,
        targetTimestamp,
        targetMode,
        previewStartedAt: targetMode === 'preview' ? now : deleteField(),
        updatedAt: now,
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
    },
    [roomId],
  );

  const startPreview = useCallback(
    (seconds = 10) => {
      const now = getServerNow();
      const clamped = Math.min(60, Math.max(5, Math.floor(seconds || 10)));
      const targetTimestamp = now + clamped * 1000;
      const targetLabel = `${clamped}-Second Rehearsal`;

      setRoom((prev) =>
        prev
          ? {
              ...prev,
              targetMode: 'preview',
              previewStartedAt: now,
              targetTimestamp,
              targetLabel,
              updatedAt: now,
            }
          : prev,
      );
      updateDoc(doc(db, 'rooms', roomId), {
        targetMode: 'preview',
        previewStartedAt: now,
        targetTimestamp,
        targetTimezone: room?.targetTimezone ?? DEFAULT_TIMEZONE,
        targetLabel,
        updatedAt: now,
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
    },
    [roomId, getServerNow, room?.targetTimezone],
  );

  const resetToReal = useCallback(() => {
    const now = Date.now();
    const tz = room?.targetTimezone || DEFAULT_TIMEZONE;
    const targetTimestamp = getMidnight2027Timestamp(tz);
    const targetLabel = `${formatTimezoneCity(tz)} Midnight`;

    setRoom((prev) =>
      prev
        ? {
            ...prev,
            targetMode: 'real',
            previewStartedAt: undefined,
            targetTimestamp,
            targetLabel,
            updatedAt: now,
          }
        : prev,
    );
    updateDoc(doc(db, 'rooms', roomId), {
      targetMode: 'real',
      previewStartedAt: deleteField(),
      targetTimestamp,
      targetTimezone: tz,
      targetLabel,
      updatedAt: now,
    }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
  }, [roomId, room?.targetTimezone]);

  const triggerConfetti = useCallback(
    (intensity: 'standard' | 'finale' = 'standard') => {
      const now = Date.now();
      const actorName =
        myParticipantRef.current?.name ||
        sanitizeDisplayName(getSavedName(), yourSlot === 'primary' ? 'Host' : 'Partner');
      const burst: ConfettiBurstEvent = {
        id: `burst-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        seed: Math.floor(Math.random() * 1_000_000),
        triggeredById: clientIdRef.current,
        triggeredByName: actorName,
        intensity,
        timestamp: now,
      };
      // Fire immediately locally and mark seen so our own snapshot doesn't double-fire
      lastConfettiIdRef.current = burst.id;
      onConfettiRef.current(burst);
      setRoom((prev) =>
        prev ? { ...prev, confettiCount: prev.confettiCount + 1, updatedAt: now } : prev,
      );
      updateDoc(doc(db, 'rooms', roomId), {
        confettiCount: increment(1),
        lastConfetti: burst,
        updatedAt: now,
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
    },
    [roomId, yourSlot],
  );

  const sendToast = useCallback(
    (message = 'Cheers to 2027') => {
      const now = Date.now();
      const actorName =
        myParticipantRef.current?.name ||
        sanitizeDisplayName(getSavedName(), yourSlot === 'primary' ? 'Host' : 'Partner');
      const toast: ToastCheerEvent = {
        id: `toast-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        triggeredById: clientIdRef.current,
        triggeredByName: actorName,
        message: message.trim().slice(0, 80) || 'Cheers to 2027',
        timestamp: now,
      };
      lastToastIdRef.current = toast.id;
      onToastRef.current(toast);
      setRoom((prev) =>
        prev ? { ...prev, toastCount: prev.toastCount + 1, updatedAt: now } : prev,
      );
      updateDoc(doc(db, 'rooms', roomId), {
        toastCount: increment(1),
        lastToast: toast,
        updatedAt: now,
      }).catch((err) => reportErrorSilently(err, OperationType.UPDATE, `rooms/${roomId}`));
    },
    [roomId, yourSlot],
  );

  const createWish = useCallback(
    (text: string) => {
      const cleaned = sanitizeWishText(text);
      if (!cleaned) return false;
      const now = Date.now();
      const id = `w-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const actorName =
        myParticipantRef.current?.name ||
        sanitizeDisplayName(getSavedName(), yourSlot === 'primary' ? 'Host' : 'Partner');
      const authorColor = myParticipantRef.current?.color ?? SLOT_COLORS[yourSlot];
      const wish: Wish = {
        id,
        authorId: clientIdRef.current,
        authorName: actorName,
        authorColor,
        text: cleaned,
        createdAt: now,
      };

      setRoom((prev) =>
        prev
          ? {
              ...prev,
              wishes: prev.wishes.some((w) => w.id === id)
                ? prev.wishes
                : [wish, ...prev.wishes],
            }
          : prev,
      );

      const path = `rooms/${roomId}/wishes/${id}`;
      setDoc(doc(db, 'rooms', roomId, 'wishes', id), wish).catch((err) =>
        reportErrorSilently(err, OperationType.CREATE, path),
      );
      return true;
    },
    [roomId, yourSlot],
  );

  const deleteWish = useCallback(
    (wishId: string) => {
      setRoom((prev) =>
        prev ? { ...prev, wishes: prev.wishes.filter((w) => w.id !== wishId) } : prev,
      );
      const path = `rooms/${roomId}/wishes/${wishId}`;
      deleteDoc(doc(db, 'rooms', roomId, 'wishes', wishId)).catch((err) =>
        reportErrorSilently(err, OperationType.DELETE, path),
      );
    },
    [roomId],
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
