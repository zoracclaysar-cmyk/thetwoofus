import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareUrl,
  computeCountdown,
  estimateClockOffset,
  formatTwoDigits,
  generateRoomId,
  getInitials,
  getMidnight2027Timestamp,
  pickBestClockOffset,
  sanitizeDisplayName,
  sanitizeRoomId,
  sanitizeWishText,
} from './countdown';

test('getMidnight2027Timestamp computes exact UTC and regional midnights', () => {
  assert.equal(getMidnight2027Timestamp('UTC'), Date.UTC(2027, 0, 1, 0, 0, 0));
  // Manila, Philippines is PHT (UTC+8) -> Dec 31, 2026 16:00 UTC (Jan 1, 2027 12:00 AM PHT)
  assert.equal(
    getMidnight2027Timestamp('Asia/Manila'),
    Date.UTC(2026, 11, 31, 16, 0, 0),
  );
  // Los Angeles is PST (UTC-8) on Jan 1, 2027 -> 08:00 UTC
  assert.equal(
    getMidnight2027Timestamp('America/Los_Angeles'),
    Date.UTC(2027, 0, 1, 8, 0, 0),
  );
  // Tokyo is JST (UTC+9) -> Dec 31, 2026 15:00 UTC
  assert.equal(
    getMidnight2027Timestamp('Asia/Tokyo'),
    Date.UTC(2026, 11, 31, 15, 0, 0),
  );
  // Invalid timezone gracefully falls back to UTC midnight
  assert.equal(
    getMidnight2027Timestamp('Not/A_Zone'),
    Date.UTC(2027, 0, 1, 0, 0, 0),
  );
});

test('computeCountdown handles counting, finale, and celebrating phases', () => {
  const target = Date.UTC(2027, 0, 1, 0, 0, 0);

  const regular = computeCountdown(target, target - (1 * 86_400_000 + 2 * 3_600_000 + 3 * 60_000 + 4_000));
  assert.equal(regular.phase, 'counting');
  assert.equal(regular.days, 1);
  assert.equal(regular.hours, 2);
  assert.equal(regular.minutes, 3);
  assert.equal(regular.seconds, 4);

  const finale = computeCountdown(target, target - 9_400);
  assert.equal(finale.phase, 'finale');
  assert.equal(finale.totalSecondsLeft, 10);

  const arrived = computeCountdown(target, target);
  assert.equal(arrived.phase, 'celebrating');
  assert.equal(arrived.remainingMs, 0);
  assert.equal(arrived.progress, 1);

  const past = computeCountdown(target, target + 5_000);
  assert.equal(past.phase, 'celebrating');
  assert.equal(past.days, 0);
  assert.equal(past.seconds, 0);
});

test('computeCountdown calculates preview progress accurately', () => {
  const start = 1_000;
  const target = 11_000;
  const mid = computeCountdown(target, 6_000, { windowStartMs: start });
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.phase, 'finale');
});

test('estimateClockOffset and pickBestClockOffset minimize RTT bias', () => {
  // Server clock is 250ms ahead of client clock, RTT is 40ms
  const sample = estimateClockOffset(1000, 1270, 1040);
  assert.equal(sample.rttMs, 40);
  assert.equal(sample.offsetMs, 250);

  const best = pickBestClockOffset([
    { offsetMs: 600, rttMs: 320 },
    { offsetMs: 248, rttMs: 24 },
    { offsetMs: 252, rttMs: 28 },
    { offsetMs: 250, rttMs: 20 },
  ]);
  assert.equal(best, 250);
});

test('room ID, display name, wish text, and share URL helpers sanitize cleanly', () => {
  assert.equal(sanitizeRoomId('  EVE-4K9P! '), 'eve-4k9p');
  assert.equal(sanitizeRoomId('ab'), null);
  assert.match(generateRoomId(() => 0), /^eve-[a-z0-9]{6}$/);
  assert.equal(sanitizeDisplayName('  Alex   Rivera  '), 'Alex Rivera');
  assert.equal(sanitizeDisplayName('   ', 'Guest'), 'Guest');
  assert.equal(sanitizeWishText('  Here is   to 2027!  '), 'Here is to 2027!');
  assert.equal(getInitials('Alex Rivera'), 'AR');
  assert.equal(getInitials('Sam'), 'SA');
  assert.equal(formatTwoDigits(7), '07');
  assert.equal(
    buildShareUrl('https://example.com', '/', 'eve-123456'),
    'https://example.com/?room=eve-123456',
  );
});
