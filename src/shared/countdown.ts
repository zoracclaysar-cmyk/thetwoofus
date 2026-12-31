import type { TimezonePreset } from './types';

export const TARGET_YEAR = 2027;
export const DEFAULT_TIMEZONE = 'Asia/Manila';
export const DEFAULT_TARGET_LABEL = 'Manila Midnight';

export const TIMEZONE_PRESETS: TimezonePreset[] = [
  { id: 'manila', label: 'Manila Midnight', timezone: 'Asia/Manila', shortCity: 'Manila' },
  { id: 'sydney', label: 'Sydney Midnight', timezone: 'Australia/Sydney', shortCity: 'Sydney' },
  { id: 'tokyo', label: 'Tokyo Midnight', timezone: 'Asia/Tokyo', shortCity: 'Tokyo' },
  { id: 'singapore', label: 'Singapore Midnight', timezone: 'Asia/Singapore', shortCity: 'Singapore' },
  { id: 'dubai', label: 'Dubai Midnight', timezone: 'Asia/Dubai', shortCity: 'Dubai' },
  { id: 'paris', label: 'Paris Midnight', timezone: 'Europe/Paris', shortCity: 'Paris' },
  { id: 'london', label: 'London Midnight', timezone: 'Europe/London', shortCity: 'London' },
  { id: 'utc', label: 'UTC Midnight', timezone: 'UTC', shortCity: 'UTC' },
  { id: 'new-york', label: 'New York Midnight', timezone: 'America/New_York', shortCity: 'New York' },
  { id: 'chicago', label: 'Chicago Midnight', timezone: 'America/Chicago', shortCity: 'Chicago' },
  { id: 'los-angeles', label: 'Los Angeles Midnight', timezone: 'America/Los_Angeles', shortCity: 'Los Angeles' },
];

export type CountdownPhase = 'counting' | 'finale' | 'celebrating';

export interface CountdownParts {
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
  phase: CountdownPhase;
  /** 0..1 progress bar ratio across the relevant window (final 24h or preview window). */
  progress: number;
  totalSecondsLeft: number;
}

const ROOM_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function sanitizeRoomId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
  if (cleaned.length < 3) return null;
  return cleaned;
}

export function generateRoomId(randomFn: () => number = Math.random): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(randomFn() * ROOM_CODE_ALPHABET.length);
    suffix += ROOM_CODE_ALPHABET[idx] ?? 'x';
  }
  return `eve-${suffix}`;
}

export function sanitizeDisplayName(raw: string | null | undefined, fallback = 'Guest'): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 28);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeWishText(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 220);
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function formatTwoDigits(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

/**
 * Returns the UTC epoch ms corresponding to 2027-01-01 00:00:00 in the given IANA timezone.
 * Falls back safely to UTC midnight if an invalid timezone identifier is supplied.
 */
export function getMidnight2027Timestamp(timezone: string): number {
  const targetYear = TARGET_YEAR;
  const fallbackUtc = Date.UTC(targetYear, 0, 1, 0, 0, 0, 0);

  if (!timezone || timezone.toUpperCase() === 'UTC') {
    return fallbackUtc;
  }

  try {
    // Compute the timezone offset at UTC midnight of Jan 1, 2027 and refine once
    // in case a DST boundary sits nearby.
    let guess = fallbackUtc;
    for (let i = 0; i < 2; i++) {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
      const parts = formatter.formatToParts(new Date(guess));
      const read = (type: string) =>
        Number(parts.find((p) => p.type === type)?.value ?? '0');

      const tzAsUtc = Date.UTC(
        read('year'),
        read('month') - 1,
        read('day'),
        read('hour'),
        read('minute'),
        read('second'),
        0,
      );
      const offsetMs = tzAsUtc - guess;
      guess = fallbackUtc - offsetMs;
    }
    return guess;
  } catch {
    return fallbackUtc;
  }
}

export function formatTimezoneCity(timezone: string): string {
  const preset = TIMEZONE_PRESETS.find((p) => p.timezone === timezone);
  if (preset) return preset.shortCity;
  if (!timezone || timezone === 'UTC') return 'UTC';
  const segments = timezone.split('/');
  return (segments[segments.length - 1] ?? timezone).replace(/_/g, ' ');
}

export function formatLocalClock(epochMs: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(epochMs));
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(epochMs));
  }
}

export function computeCountdown(
  targetTimestamp: number,
  serverNowMs: number,
  options?: { windowStartMs?: number; windowDurationMs?: number },
): CountdownParts {
  const rawRemaining = targetTimestamp - serverNowMs;
  if (rawRemaining <= 0) {
    return {
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      milliseconds: 0,
      phase: 'celebrating',
      progress: 1,
      totalSecondsLeft: 0,
    };
  }

  // Ceil seconds slightly inside the last millisecond avoids flickering "00" before arrival.
  const totalSecondsLeft = Math.ceil(rawRemaining / 1000);
  const days = Math.floor(rawRemaining / 86_400_000);
  const hours = Math.floor((rawRemaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((rawRemaining % 3_600_000) / 60_000);
  const seconds = Math.floor((rawRemaining % 60_000) / 1000);
  const milliseconds = Math.floor(rawRemaining % 1000);

  const phase: CountdownPhase = rawRemaining <= 10_000 ? 'finale' : 'counting';

  const defaultWindow = 24 * 60 * 60 * 1000;
  let progress = 0;
  if (options?.windowStartMs !== undefined && targetTimestamp > options.windowStartMs) {
    const span = targetTimestamp - options.windowStartMs;
    progress = Math.min(1, Math.max(0, (serverNowMs - options.windowStartMs) / span));
  } else {
    const span = options?.windowDurationMs ?? defaultWindow;
    progress = Math.min(1, Math.max(0, 1 - rawRemaining / span));
  }

  return {
    remainingMs: rawRemaining,
    days,
    hours,
    minutes,
    seconds,
    milliseconds,
    phase,
    progress,
    totalSecondsLeft,
  };
}

/**
 * Estimates clock offset (serverTime - clientTime) using NTP midpoint formula.
 * Positive offset means the server clock is ahead of the client clock.
 */
export function estimateClockOffset(
  clientSendTime: number,
  serverTime: number,
  clientReceiveTime: number,
): { offsetMs: number; rttMs: number } {
  const rttMs = Math.max(0, clientReceiveTime - clientSendTime);
  const midpoint = clientSendTime + rttMs / 2;
  const offsetMs = serverTime - midpoint;
  return { offsetMs, rttMs };
}

/**
 * Keeps the lowest-RTT sample bias by selecting the median offset of the best recent samples.
 */
export function pickBestClockOffset(
  samples: Array<{ offsetMs: number; rttMs: number }>,
): number {
  if (samples.length === 0) return 0;
  const sortedByRtt = [...samples].sort((a, b) => a.rttMs - b.rttMs);
  const top = sortedByRtt.slice(0, Math.min(3, sortedByRtt.length));
  const offsets = top.map((s) => s.offsetMs).sort((a, b) => a - b);
  return offsets[Math.floor(offsets.length / 2)] ?? 0;
}

export function buildShareUrl(origin: string, pathname: string, roomId: string): string {
  const basePath = pathname === '/' ? '/' : pathname;
  const url = new URL(basePath, origin);
  url.searchParams.set('room', roomId);
  return url.toString();
}
