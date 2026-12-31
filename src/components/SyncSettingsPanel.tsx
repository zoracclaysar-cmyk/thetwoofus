import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Play, RotateCcw } from 'lucide-react';
import {
  TIMEZONE_PRESETS,
  formatTimezoneCity,
  getMidnight2027Timestamp,
} from '../shared/countdown';
import type { RoomState } from '../shared/types';

interface SyncSettingsPanelProps {
  room: RoomState;
  shareUrl: string;
  copied: boolean;
  browserTimezone: string;
  clockOffsetMs: number;
  rttMs: number | null;
  onCopyLink: () => void;
  onUpdateTitle: (title: string) => void;
  onSelectTimezone: (timezone: string, label: string, timestamp: number) => void;
  onStartPreview: (seconds: number) => void;
  onResetToReal: () => void;
}

export function SyncSettingsPanel({
  room,
  shareUrl,
  copied,
  browserTimezone,
  clockOffsetMs,
  rttMs,
  onCopyLink,
  onUpdateTitle,
  onSelectTimezone,
  onStartPreview,
  onResetToReal,
}: SyncSettingsPanelProps) {
  const [titleDraft, setTitleDraft] = useState(room.title);
  const [titleSaved, setTitleSaved] = useState(false);

  useEffect(() => {
    setTitleDraft(room.title);
  }, [room.title]);

  const handleSaveTitle = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = titleDraft.trim();
    if (!cleaned) return;
    onUpdateTitle(cleaned);
    setTitleSaved(true);
    setTimeout(() => setTitleSaved(false), 1800);
  };

  const hasBrowserTzInPresets = TIMEZONE_PRESETS.some(
    (preset) => preset.timezone === browserTimezone,
  );

  return (
    <section
      aria-label="Room sync and sharing settings"
      className="mx-auto w-full max-w-2xl space-y-8"
    >
      <div className="text-center">
        <h2 className="font-display-lining text-3xl font-medium tracking-tight text-[#f7f3eb] sm:text-4xl">
          Shared Room &amp; Sync
        </h2>
        <p className="mt-2 text-sm text-[#f7f3eb]/62">
          Changes here sync immediately for both people watching this link.
        </p>
      </div>

      {/* Shareable Invite Link */}
      <div className="rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/70 p-5 backdrop-blur-sm">
        <label
          htmlFor="share-url-input"
          className="block text-xs font-medium tracking-[0.14em] text-[#e6c687]/90 uppercase"
        >
          Shareable Viewing Link
        </label>
        <p className="mt-1 text-xs text-[#f7f3eb]/52">
          Send this URL to the second person so you both share the exact same countdown and confetti bursts.
        </p>
        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <input
            id="share-url-input"
            type="text"
            readOnly
            value={shareUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-md border border-[#f7f3eb]/14 bg-[#0b0d12]/85 px-3 py-2.5 font-mono text-xs text-[#f7f3eb]/85 focus:border-[#e6c687]/70 focus:outline-none"
          />
          <button
            type="button"
            onClick={onCopyLink}
            className="inline-flex cursor-pointer shrink-0 items-center justify-center gap-2 rounded-md bg-[#e6c687] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[#0b0d12] transition-colors hover:bg-[#f0dbb0]"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy Link
              </>
            )}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#f7f3eb]/48 font-mono tabular-nums">
          <span>Room {room.roomId}</span>
          <span aria-hidden="true">·</span>
          <span>Clock offset {clockOffsetMs >= 0 ? `+${clockOffsetMs}` : clockOffsetMs}ms</span>
          {rttMs !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span>Round trip {rttMs}ms</span>
            </>
          )}
        </div>
      </div>

      {/* Synchronized Rehearsal */}
      <div className="rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/70 p-5 backdrop-blur-sm">
        <h3 className="text-xs font-medium tracking-[0.14em] text-[#e6c687]/90 uppercase">
          Midnight Rehearsal
        </h3>
        <p className="mt-1.5 text-sm text-[#f7f3eb]/68">
          Preview the final 10-second countdown and celebratory confetti burst together before midnight arrives.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onStartPreview(10)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#e6c687]/45 bg-[#e6c687]/12 px-4 py-2 text-sm font-medium whitespace-nowrap text-[#e6c687] transition-colors hover:bg-[#e6c687]/20"
          >
            <Play className="h-3.5 w-3.5" />
            Test 10s Countdown
          </button>

          {room.targetMode === 'preview' && (
            <button
              type="button"
              onClick={onResetToReal}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#f7f3eb]/18 px-4 py-2 text-sm font-medium whitespace-nowrap text-[#f7f3eb]/85 transition-colors hover:border-[#f7f3eb]/45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Return to Real 2027
            </button>
          )}
        </div>
      </div>

      {/* Room Heading */}
      <form
        onSubmit={handleSaveTitle}
        className="rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/70 p-5 backdrop-blur-sm"
      >
        <label
          htmlFor="room-title-input"
          className="block text-xs font-medium tracking-[0.14em] text-[#e6c687]/90 uppercase"
        >
          Shared Heading
        </label>
        <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <input
            id="room-title-input"
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            maxLength={48}
            placeholder="Together into 2027"
            className="min-w-0 flex-1 rounded-md border border-[#f7f3eb]/14 bg-[#0b0d12]/85 px-3 py-2 text-sm text-[#f7f3eb] focus:border-[#e6c687]/70 focus:outline-none"
          />
          <button
            type="submit"
            className="cursor-pointer shrink-0 rounded-md border border-[#f7f3eb]/20 px-4 py-2 text-sm font-medium whitespace-nowrap text-[#f7f3eb] transition-colors hover:border-[#e6c687]/60 hover:text-[#e6c687]"
          >
            {titleSaved ? 'Saved' : 'Update Heading'}
          </button>
        </div>
      </form>

      {/* Midnight Timezone Target */}
      <div className="rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/70 p-5 backdrop-blur-sm">
        <h3 className="text-xs font-medium tracking-[0.14em] text-[#e6c687]/90 uppercase">
          Synchronized Midnight Timezone
        </h3>
        <p className="mt-1.5 text-sm text-[#f7f3eb]/62">
          Both viewers always count down to the exact same moment in time. Pick whose midnight to celebrate.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {!hasBrowserTzInPresets && (
            <button
              type="button"
              onClick={() => {
                const label = `${formatTimezoneCity(browserTimezone)} Midnight`;
                onSelectTimezone(
                  browserTimezone,
                  label,
                  getMidnight2027Timestamp(browserTimezone),
                );
              }}
              className={`cursor-pointer rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                room.targetMode === 'real' && room.targetTimezone === browserTimezone
                  ? 'border-[#e6c687] bg-[#e6c687]/14 text-[#e6c687]'
                  : 'border-[#f7f3eb]/12 bg-[#0b0d12]/60 text-[#f7f3eb]/78 hover:border-[#f7f3eb]/30'
              }`}
            >
              {formatTimezoneCity(browserTimezone)} (Local)
            </button>
          )}

          {TIMEZONE_PRESETS.map((preset) => {
            const isSelected =
              room.targetMode === 'real' && room.targetTimezone === preset.timezone;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onSelectTimezone(
                    preset.timezone,
                    preset.label,
                    getMidnight2027Timestamp(preset.timezone),
                  )
                }
                className={`cursor-pointer rounded-md border px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'border-[#e6c687] bg-[#e6c687]/14 text-[#e6c687]'
                    : 'border-[#f7f3eb]/12 bg-[#0b0d12]/60 text-[#f7f3eb]/78 hover:border-[#f7f3eb]/30'
                }`}
              >
                {preset.shortCity}
                {preset.timezone === browserTimezone ? ' (Local)' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
