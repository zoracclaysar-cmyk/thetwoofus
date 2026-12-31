import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, PartyPopper, Volume2, VolumeX, Wine } from 'lucide-react';
import {
  DEFAULT_TARGET_LABEL,
  DEFAULT_TIMEZONE,
  buildShareUrl,
  computeCountdown,
  formatTwoDigits,
  generateRoomId,
  getMidnight2027Timestamp,
  sanitizeRoomId,
} from './shared/countdown';
import type { ConfettiBurstEvent, ToastCheerEvent } from './shared/types';
import { useRoomSync } from './hooks/useRoomSync';
import { ConfettiCanvas, type ConfettiCanvasHandle } from './components/ConfettiCanvas';
import { CountdownDisplay } from './components/CountdownDisplay';
import { PartnerStrip } from './components/PartnerStrip';
import { SharedWishesPanel } from './components/SharedWishesPanel';
import { SyncSettingsPanel } from './components/SyncSettingsPanel';
import { playConfettiPop, playMidnightChord, playTickChime, primeAudio } from './utils/audio';

type ActiveView = 'countdown' | 'wishes' | 'sync';

const BACKDROP_IMAGE = '/src/assets/images/midnight_rooftop_2027_1798712517800.jpg';

function resolveInitialRoomId(): string {
  const params = new URLSearchParams(window.location.search);
  const existing = sanitizeRoomId(params.get('room'));
  if (existing) return existing;

  const created = generateRoomId();
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('room', created);
  window.history.replaceState({}, '', nextUrl.toString());
  return created;
}

export default function App() {
  const [roomId] = useState<string>(() => resolveInitialRoomId());
  const [activeView, setActiveView] = useState<ActiveView>('countdown');
  const [copied, setCopied] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [serverNow, setServerNow] = useState<number>(() => Date.now());
  const [activeParticles, setActiveParticles] = useState(0);
  const [floatingToast, setFloatingToast] = useState<ToastCheerEvent | null>(null);

  const confettiRef = useRef<ConfettiCanvasHandle | null>(null);
  const soundEnabledRef = useRef(false);
  const toastClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCelebratedTargetRef = useRef<number | null>(null);
  const lastTickSecondRef = useRef<number | null>(null);

  soundEnabledRef.current = soundEnabled;

  const showFloatingToast = useCallback((toast: ToastCheerEvent) => {
    setFloatingToast(toast);
    if (toastClearTimerRef.current) {
      clearTimeout(toastClearTimerRef.current);
    }
    toastClearTimerRef.current = setTimeout(() => {
      setFloatingToast((current) => (current?.id === toast.id ? null : current));
    }, 3650);
  }, []);

  const handleConfettiBurst = useCallback(
    (burst: ConfettiBurstEvent) => {
      confettiRef.current?.launchBurst(burst.seed, burst.intensity);
      if (soundEnabledRef.current) {
        playConfettiPop();
      }
      showFloatingToast({
        id: burst.id,
        triggeredById: burst.triggeredById,
        triggeredByName: burst.triggeredByName,
        message: `${burst.triggeredByName} launched confetti`,
        timestamp: burst.timestamp,
      });
    },
    [showFloatingToast],
  );

  const handleToastCheer = useCallback(
    (toast: ToastCheerEvent) => {
      confettiRef.current?.spawnSkyBurst(0.5, 0.34, 34);
      if (soundEnabledRef.current) {
        playConfettiPop();
      }
      showFloatingToast({
        ...toast,
        message: `${toast.triggeredByName}: ${toast.message}`,
      });
    },
    [showFloatingToast],
  );

  const {
    room,
    status,
    clientId,
    browserTimezone,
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
  } = useRoomSync({
    roomId,
    onConfettiBurst: handleConfettiBurst,
    onToastCheer: handleToastCheer,
  });

  // Clean up toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastClearTimerRef.current) {
        clearTimeout(toastClearTimerRef.current);
      }
    };
  }, []);

  // High-precision synchronized tick driven by server clock offset
  useEffect(() => {
    const updateTick = () => setServerNow(getServerNow());
    updateTick();
    const intervalMs = room?.targetMode === 'preview' ? 100 : 200;
    const id = window.setInterval(updateTick, intervalMs);
    return () => window.clearInterval(id);
  }, [getServerNow, room?.targetMode]);

  const defaultManilaTarget = useMemo(
    () => getMidnight2027Timestamp(DEFAULT_TIMEZONE),
    [],
  );

  const countdown = useMemo(() => {
    return computeCountdown(room?.targetTimestamp ?? defaultManilaTarget, serverNow, {
      windowStartMs:
        room?.targetMode === 'preview' ? room.previewStartedAt : undefined,
    });
  }, [room?.targetTimestamp, room?.targetMode, room?.previewStartedAt, serverNow, defaultManilaTarget]);

  // Synchronized finale ticks, ambient sparks, and midnight arrival fireworks
  useEffect(() => {
    if (!room) return;

    if (countdown.phase === 'finale') {
      if (lastTickSecondRef.current !== countdown.totalSecondsLeft) {
        lastTickSecondRef.current = countdown.totalSecondsLeft;
        confettiRef.current?.spawnAmbientSpark();
        confettiRef.current?.spawnAmbientSpark();
        if (soundEnabledRef.current) {
          playTickChime(countdown.totalSecondsLeft);
        }
      }
      return;
    }

    lastTickSecondRef.current = null;

    if (countdown.phase === 'celebrating') {
      if (lastCelebratedTargetRef.current !== room.targetTimestamp) {
        lastCelebratedTargetRef.current = room.targetTimestamp;
        const seedBase = Math.abs(Math.floor(room.targetTimestamp / 1000)) % 999983;
        confettiRef.current?.launchBurst(seedBase, 'finale');
        window.setTimeout(() => {
          confettiRef.current?.launchBurst(seedBase + 17, 'finale');
        }, 750);
        if (soundEnabledRef.current) {
          playMidnightChord();
        }
      }
    } else if (lastCelebratedTargetRef.current === room.targetTimestamp) {
      lastCelebratedTargetRef.current = null;
    }
  }, [countdown.phase, countdown.totalSecondsLeft, room]);

  // Periodic gentle celebration bursts while staying on the midnight arrival screen
  useEffect(() => {
    if (countdown.phase !== 'celebrating') return;
    const id = window.setInterval(() => {
      confettiRef.current?.spawnSkyBurst(
        0.22 + Math.random() * 0.56,
        0.18 + Math.random() * 0.25,
        36,
      );
    }, 3400);
    return () => window.clearInterval(id);
  }, [countdown.phase]);

  const shareUrl = useMemo(() => {
    return buildShareUrl(window.location.origin, window.location.pathname, roomId);
  }, [roomId]);

  const handleCopyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Fallback copy method for restricted clipboard environments
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // Silently ignore
      }
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  }, [shareUrl]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) primeAudio();
      return next;
    });
  }, []);

  const handleCelebrate = useCallback(() => {
    if (soundEnabledRef.current) primeAudio();
    triggerConfetti(countdown.phase === 'celebrating' ? 'finale' : 'standard');
  }, [countdown.phase, triggerConfetti]);

  const handleRaiseGlass = useCallback(() => {
    if (soundEnabledRef.current) primeAudio();
    sendToast('Cheers to 2027!');
  }, [sendToast]);

  const handleStartPreview = useCallback(
    (seconds: number) => {
      lastCelebratedTargetRef.current = null;
      startPreview(seconds);
      setActiveView('countdown');
    },
    [startPreview],
  );

  const handleReturnToReal = useCallback(() => {
    lastCelebratedTargetRef.current = null;
    resetToReal();
    setActiveView('countdown');
  }, [resetToReal]);

  const wishCount = room?.wishes.length ?? 0;

  return (
    <div
      className="relative min-h-screen w-full overflow-x-hidden bg-[#0b0d12] text-[#f7f3eb]"
      data-room-id={roomId}
      data-active-particles={activeParticles}
    >
      {/* Atmospheric midnight rooftop backdrop with measured obsidian scrim */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0b0d12]">
        {!backdropFailed ? (
          <img
            src={BACKDROP_IMAGE}
            alt="Architectural rooftop terrace overlooking golden distant fireworks at midnight"
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_20%,rgba(230,198,135,0.14),transparent_62%),linear-gradient(180deg,#0b0d12_0%,#121620_60%,#0b0d12_100%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0d12]/82 via-[#0b0d12]/58 to-[#0b0d12]/94" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,transparent_0%,rgba(11,13,18,0.62)_85%)]" />
      </div>

      {/* Full-viewport physics confetti canvas */}
      <ConfettiCanvas
        ref={confettiRef}
        onActiveParticlesChange={setActiveParticles}
      />

      {/* Synchronized live cheer/confetti toast */}
      {floatingToast && (
        <div
          key={floatingToast.id}
          role="status"
          aria-live="polite"
          data-testid="live-toast"
          className="animate-toast-float pointer-events-none fixed top-24 left-1/2 z-40 rounded-md border border-[#e6c687]/40 bg-[#131720]/90 px-4 py-2 text-xs font-medium tracking-wide whitespace-nowrap text-[#f7f3eb] shadow-lg backdrop-blur-md"
        >
          {floatingToast.message}
        </div>
      )}

      {/* Content shell */}
      <div className="relative z-10 flex min-h-screen flex-col">
        {/* Top Bar Contract: 3 zones, single row, whitespace-nowrap */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2.5 border-b border-[#f7f3eb]/10 bg-[#0b0d12]/72 px-4 backdrop-blur-md sm:gap-8 sm:px-8 lg:px-12">
          <a
            href={shareUrl}
            onClick={(e) => {
              e.preventDefault();
              setActiveView('countdown');
            }}
            className="font-display-lining shrink-0 whitespace-nowrap text-lg font-medium tracking-tight text-[#f7f3eb] transition-colors hover:text-[#e6c687] sm:text-2xl"
          >
            Midnight 2027
          </a>

          <nav
            aria-label="Primary"
            className="flex items-center gap-3 text-[13px] sm:gap-7 sm:text-sm"
          >
            <button
              type="button"
              onClick={() => setActiveView('countdown')}
              aria-current={activeView === 'countdown' ? 'page' : undefined}
              className={`cursor-pointer shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                activeView === 'countdown'
                  ? 'border-b border-[#e6c687] text-[#f7f3eb]'
                  : 'text-[#f7f3eb]/62 hover:text-[#f7f3eb]'
              }`}
            >
              Countdown
            </button>
            <button
              type="button"
              onClick={() => setActiveView('wishes')}
              aria-current={activeView === 'wishes' ? 'page' : undefined}
              className={`cursor-pointer shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                activeView === 'wishes'
                  ? 'border-b border-[#e6c687] text-[#f7f3eb]'
                  : 'text-[#f7f3eb]/62 hover:text-[#f7f3eb]'
              }`}
            >
              Wishes{wishCount > 0 ? ` (${wishCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('sync')}
              aria-current={activeView === 'sync' ? 'page' : undefined}
              className={`cursor-pointer shrink-0 whitespace-nowrap py-1 font-medium transition-colors ${
                activeView === 'sync'
                  ? 'border-b border-[#e6c687] text-[#f7f3eb]'
                  : 'text-[#f7f3eb]/62 hover:text-[#f7f3eb]'
              }`}
            >
              Sync
            </button>
          </nav>

          <button
            type="button"
            onClick={handleCopyLink}
            aria-label={copied ? 'Invite link copied' : 'Copy invite link'}
            className="inline-flex h-9 w-9 cursor-pointer shrink-0 items-center justify-center gap-2 rounded-md bg-[#e6c687] text-xs font-semibold whitespace-nowrap text-[#0b0d12] transition-colors hover:bg-[#f0dbb0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6c687] sm:h-auto sm:w-auto sm:px-4 sm:py-2 sm:text-sm"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">Copy Invite Link</span>
              </>
            )}
          </button>
        </header>

        {/* Main Stage */}
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-5 py-10 sm:px-8 sm:py-14">
          {errorMessage && (
            <div
              role="alert"
              className="mb-6 rounded-md border border-[#d89a8a]/40 bg-[#131720]/80 px-4 py-2.5 text-center text-xs text-[#d89a8a]"
            >
              {errorMessage}
            </div>
          )}

          {activeView === 'countdown' ? (
            <div className="flex flex-col items-center gap-10 sm:gap-12">
              <CountdownDisplay
                countdown={countdown}
                roomTitle={room?.title ?? 'Together into 2027'}
                targetLabel={room?.targetLabel ?? DEFAULT_TARGET_LABEL}
                targetMode={room?.targetMode ?? 'real'}
                targetTimestamp={room?.targetTimestamp ?? defaultManilaTarget}
                targetTimezone={room?.targetTimezone ?? DEFAULT_TIMEZONE}
                onReturnToReal={handleReturnToReal}
              />

              {/* Celebratory shared action row */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleCelebrate}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#e6c687] px-5 py-2.5 text-sm font-semibold whitespace-nowrap text-[#0b0d12] transition-colors hover:bg-[#f0dbb0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6c687]"
                >
                  <PartyPopper className="h-4 w-4" />
                  Launch Confetti
                </button>

                <button
                  type="button"
                  onClick={handleRaiseGlass}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#f7f3eb]/20 bg-[#131720]/65 px-5 py-2.5 text-sm font-medium whitespace-nowrap text-[#f7f3eb] backdrop-blur-sm transition-colors hover:border-[#e6c687]/60 hover:text-[#e6c687] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6c687]"
                >
                  <Wine className="h-4 w-4" />
                  Raise a Glass
                </button>

                <button
                  type="button"
                  onClick={toggleSound}
                  aria-label={soundEnabled ? 'Mute celebration sound' : 'Enable celebration sound'}
                  aria-pressed={soundEnabled}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#f7f3eb]/15 bg-[#131720]/55 px-4 py-2.5 text-sm font-medium whitespace-nowrap text-[#f7f3eb]/78 backdrop-blur-sm transition-colors hover:border-[#f7f3eb]/40 hover:text-[#f7f3eb]"
                >
                  {soundEnabled ? (
                    <>
                      <Volume2 className="h-4 w-4 text-[#e6c687]" />
                      Sound On
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-4 w-4" />
                      Sound Off
                    </>
                  )}
                </button>

                {countdown.phase === 'celebrating' && room?.targetMode === 'preview' && (
                  <button
                    type="button"
                    onClick={handleReturnToReal}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#e6c687]/40 bg-[#131720]/70 px-4 py-2.5 text-sm font-medium whitespace-nowrap text-[#e6c687] backdrop-blur-sm transition-colors hover:border-[#e6c687] hover:bg-[#e6c687]/10"
                  >
                    Return to Real 2027
                  </button>
                )}
              </div>

              <PartnerStrip
                participants={room?.participants ?? []}
                clientId={clientId}
                serverNow={serverNow}
                connectionStatus={status}
                rttMs={rttMs}
                onRenameSelf={renameSelf}
                onCopyLink={handleCopyLink}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              {/* Quiet mini synchronized clock bar so you never lose sight of midnight */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f7f3eb]/10 pb-4 text-xs text-[#f7f3eb]/65">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-sm font-medium text-[#e6c687] tabular-nums">
                    {countdown.phase === 'celebrating'
                      ? '2027 · Midnight Arrived'
                      : `${formatTwoDigits(countdown.days)}d ${formatTwoDigits(countdown.hours)}h ${formatTwoDigits(countdown.minutes)}m ${formatTwoDigits(countdown.seconds)}s`}
                  </span>
                  <span aria-hidden="true" className="text-[#f7f3eb]/25">·</span>
                  <span>{room?.targetLabel ?? DEFAULT_TARGET_LABEL}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCelebrate}
                  className="cursor-pointer font-medium text-[#e6c687] underline underline-offset-4 transition-colors hover:text-[#f7f3eb] whitespace-nowrap"
                >
                  Launch Confetti
                </button>
              </div>

              {activeView === 'wishes' ? (
                <SharedWishesPanel
                  wishes={room?.wishes ?? []}
                  clientId={clientId}
                  onCreateWish={createWish}
                  onDeleteWish={deleteWish}
                />
              ) : room ? (
                <SyncSettingsPanel
                  room={room}
                  shareUrl={shareUrl}
                  copied={copied}
                  browserTimezone={browserTimezone}
                  clockOffsetMs={clockOffsetMs}
                  rttMs={rttMs}
                  onCopyLink={handleCopyLink}
                  onUpdateTitle={updateRoomTitle}
                  onSelectTimezone={(tz, label, ts) =>
                    setTarget(tz, label, ts, 'real')
                  }
                  onStartPreview={handleStartPreview}
                  onResetToReal={handleReturnToReal}
                />
              ) : (
                <p className="py-12 text-center text-sm text-[#f7f3eb]/55">
                  Connecting to your shared room...
                </p>
              )}
            </div>
          )}
        </main>

        {/* Quiet minimal footer */}
        <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#f7f3eb]/8 px-5 py-4 text-xs text-[#f7f3eb]/45 sm:px-8 lg:px-12">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span data-testid="confetti-count" className="font-mono tabular-nums">
              {room?.confettiCount ?? 0} confetti {(room?.confettiCount ?? 0) === 1 ? 'burst' : 'bursts'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {room?.toastCount ?? 0} {(room?.toastCount ?? 0) === 1 ? 'toast' : 'toasts'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">Room {roomId}</span>
          </div>

          <button
            type="button"
            onClick={() => handleStartPreview(10)}
            className="cursor-pointer whitespace-nowrap text-[#f7f3eb]/62 underline underline-offset-4 transition-colors hover:text-[#e6c687]"
          >
            Rehearse 10s Countdown Together
          </button>
        </footer>
      </div>
    </div>
  );
}
