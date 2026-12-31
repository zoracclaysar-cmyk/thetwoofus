import { formatTwoDigits, type CountdownParts } from '../shared/countdown';
import type { TargetMode } from '../shared/types';

interface CountdownDisplayProps {
  countdown: CountdownParts;
  roomTitle: string;
  targetLabel: string;
  targetMode: TargetMode;
  targetTimestamp: number;
  targetTimezone: string;
  onReturnToReal: () => void;
}

export function CountdownDisplay({
  countdown,
  roomTitle,
  targetLabel,
  targetMode,
  targetTimestamp,
  targetTimezone,
  onReturnToReal,
}: CountdownDisplayProps) {
  const isFinale = countdown.phase === 'finale';
  const isCelebrating = countdown.phase === 'celebrating';

  const formattedTargetDate = (() => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: targetTimezone || 'Asia/Manila',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(targetTimestamp));
    } catch {
      return 'January 1, 2027 · 12:00 AM';
    }
  })();

  if (isCelebrating) {
    return (
      <section
        aria-live="polite"
        data-state="celebrating"
        className="flex flex-col items-center text-center"
      >
        <p className="text-xs font-medium tracking-[0.22em] text-[#e6c687] uppercase">
          {targetMode === 'preview' ? 'Rehearsal Complete · Synchronized' : `${targetLabel} · Arrived`}
        </p>

        <h1 className="font-display-lining text-balance mt-4 text-[clamp(3.1rem,8.5vw,7.25rem)] leading-[0.95] font-medium tracking-tight text-[#f7f3eb]">
          Happy New Year,
          <span className="block italic text-[#e6c687]">2027</span>
        </h1>

        <p className="mt-5 max-w-lg text-sm leading-relaxed text-[#f7f3eb]/72 sm:text-base">
          {targetMode === 'preview'
            ? 'Both screens reached midnight together. Switch back whenever you are ready for the real countdown.'
            : `${roomTitle} — watched together as the clock turned to midnight.`}
        </p>
      </section>
    );
  }

  const units = [
    { key: 'days', value: formatTwoDigits(countdown.days), label: countdown.days === 1 ? 'Day' : 'Days' },
    { key: 'hours', value: formatTwoDigits(countdown.hours), label: countdown.hours === 1 ? 'Hour' : 'Hours' },
    { key: 'minutes', value: formatTwoDigits(countdown.minutes), label: countdown.minutes === 1 ? 'Minute' : 'Minutes' },
    { key: 'seconds', value: formatTwoDigits(countdown.seconds), label: countdown.seconds === 1 ? 'Second' : 'Seconds' },
  ];

  // When in the final 10 seconds, spotlight the single monumental digit for dramatic impact
  if (isFinale) {
    return (
      <section
        aria-live="assertive"
        data-state="finale"
        className="flex flex-col items-center text-center"
      >
        <p className="text-xs font-medium tracking-[0.22em] text-[#e6c687] uppercase">
          {targetMode === 'preview' ? 'Rehearsal Finale' : 'Final Seconds to 2027'}
        </p>

        <div
          key={countdown.totalSecondsLeft}
          className="font-display-lining animate-digit-pulse mt-2 text-[clamp(7rem,22vw,14rem)] leading-[0.88] font-medium tracking-tight text-[#e6c687]"
          aria-label={`${countdown.totalSecondsLeft} seconds remaining`}
        >
          {countdown.totalSecondsLeft}
        </div>

        <p className="mt-4 text-sm text-[#f7f3eb]/70">
          {targetLabel} · Synchronized countdown
        </p>

        <div
          className="mt-7 h-px w-full max-w-md overflow-hidden bg-[#f7f3eb]/15"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(countdown.progress * 100)}
          aria-label="Countdown progress"
        >
          <div
            className="h-full origin-left bg-[#e6c687] transition-transform duration-150 ease-linear"
            style={{ transform: `scaleX(${countdown.progress})` }}
          />
        </div>

        {targetMode === 'preview' && (
          <button
            type="button"
            onClick={onReturnToReal}
            className="mt-7 cursor-pointer text-xs font-medium tracking-wide text-[#f7f3eb]/65 underline underline-offset-4 transition-colors hover:text-[#e6c687] whitespace-nowrap"
          >
            Return to Real 2027
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Synchronized countdown to 2027"
      data-state="counting"
      className="flex w-full flex-col items-center text-center"
    >
      <div className="flex flex-col items-center justify-center gap-y-1 text-xs font-medium tracking-[0.16em] text-[#f7f3eb]/68 uppercase sm:flex-row sm:gap-x-2.5">
        <span>{targetLabel}</span>
        <span aria-hidden="true" className="hidden text-[#f7f3eb]/30 sm:inline">·</span>
        <span>{formattedTargetDate}</span>
      </div>

      <h1 className="font-display-lining text-balance mt-3 text-[clamp(2rem,4vw,3.1rem)] leading-tight font-medium tracking-tight text-[#f7f3eb]">
        {roomTitle}
      </h1>

      <div
        className="mt-7 grid w-full max-w-4xl grid-cols-2 items-baseline gap-y-6 border-y border-[#f7f3eb]/12 py-6 sm:mt-8 sm:grid-cols-4 sm:gap-y-0 sm:py-9"
        role="timer"
        aria-live="off"
        data-testid="countdown-timer"
      >
        {units.map((unit, idx) => (
          <div
            key={unit.key}
            className={`flex flex-col items-center px-3 ${
              idx > 0 ? 'sm:border-l sm:border-[#f7f3eb]/10' : ''
            } ${idx % 2 === 1 ? 'border-l border-[#f7f3eb]/10 sm:border-l' : ''}`}
          >
            <span
              data-testid={`timer-${unit.key}`}
              className="font-display-lining text-[clamp(3.25rem,8vw,6.25rem)] leading-none font-medium tracking-tight text-[#f7f3eb]"
            >
              {unit.value}
            </span>
            <span className="mt-2.5 text-[11px] font-medium tracking-[0.2em] text-[#e6c687]/88 uppercase">
              {unit.label}
            </span>
          </div>
        ))}
      </div>

      <div
        className="mt-6 h-px w-full max-w-lg overflow-hidden bg-[#f7f3eb]/12"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(countdown.progress * 100)}
        aria-label="Progress toward midnight"
      >
        <div
          className="h-full origin-left bg-[#e6c687]/85 transition-transform duration-300 ease-out"
          style={{ transform: `scaleX(${Math.max(0.015, countdown.progress)})` }}
        />
      </div>

      {targetMode === 'preview' && (
        <div className="mt-5 flex items-center gap-4 text-xs text-[#e6c687]">
          <span>Rehearsal mode active</span>
          <button
            type="button"
            onClick={onReturnToReal}
            className="cursor-pointer underline underline-offset-4 transition-colors hover:text-[#f7f3eb] whitespace-nowrap"
          >
            Return to Real 2027
          </button>
        </div>
      )}
    </section>
  );
}
