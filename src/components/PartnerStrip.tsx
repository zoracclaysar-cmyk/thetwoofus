import { useState, type FormEvent } from 'react';
import { Check, Pencil } from 'lucide-react';
import { formatLocalClock, formatTimezoneCity, getInitials } from '../shared/countdown';
import type { Participant } from '../shared/types';
import type { ConnectionStatus } from '../hooks/useRoomSync';

interface PartnerStripProps {
  participants: Participant[];
  clientId: string;
  serverNow: number;
  connectionStatus: ConnectionStatus;
  rttMs: number | null;
  onRenameSelf: (name: string) => void;
  onCopyLink: () => void;
}

export function PartnerStrip({
  participants,
  clientId,
  serverNow,
  connectionStatus,
  rttMs,
  onRenameSelf,
  onCopyLink,
}: PartnerStripProps) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');

  const self = participants.find((p) => p.clientId === clientId) ?? null;
  const others = participants.filter((p) => p.clientId !== clientId);
  // Prefer a currently connected partner; otherwise show the most recently seen one
  const partner =
    others.find((p) => p.connected) ??
    [...others].sort((a, b) => b.lastSeenAt - a.lastSeenAt)[0] ??
    null;

  const connectedCount = participants.filter((p) => p.connected).length;

  const startEditing = () => {
    setDraftName(self?.name ?? '');
    setEditing(true);
  };

  const commitName = (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameSelf(trimmed);
    }
    setEditing(false);
  };

  const syncLabel =
    connectionStatus === 'connected'
      ? rttMs !== null
        ? `Synced · ${rttMs}ms`
        : 'Synced'
      : connectionStatus === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';

  return (
    <section
      aria-label="Watching together"
      className="mx-auto w-full max-w-3xl border-t border-[#f7f3eb]/12 pt-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#f7f3eb]/58">
        <div className="flex items-center gap-2">
          <span
            data-testid="live-viewer-count"
            className="text-[#f7f3eb]/85 font-medium"
          >
            {connectedCount === 0
              ? 'Connecting to room'
              : connectedCount === 1
                ? '1 watching now'
                : `${connectedCount} watching together`}
          </span>
          <span aria-hidden="true" className="text-[#f7f3eb]/30">·</span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                connectionStatus === 'connected' ? 'bg-[#e6c687]' : 'bg-[#f7f3eb]/35'
              }`}
            />
            {syncLabel}
          </span>
        </div>

        <span className="text-[#f7f3eb]/48">
          Shared room link updates both screens instantly
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Slot 1: You */}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/58 px-4 py-3.5 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-medium"
              style={{
                borderColor: `${self?.color ?? '#e6c687'}66`,
                color: self?.color ?? '#e6c687',
                backgroundColor: `${self?.color ?? '#e6c687'}14`,
              }}
              aria-hidden="true"
            >
              {getInitials(self?.name ?? 'You')}
            </div>

            <div className="min-w-0">
              {editing ? (
                <form onSubmit={commitName} className="flex items-center gap-1.5">
                  <label htmlFor="display-name-input" className="sr-only">
                    Your display name
                  </label>
                  <input
                    id="display-name-input"
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={28}
                    autoFocus
                    onBlur={() => commitName()}
                    className="w-36 rounded border border-[#e6c687]/50 bg-[#0b0d12] px-2 py-0.5 text-sm text-[#f7f3eb] outline-none focus-visible:border-[#e6c687]"
                    placeholder="Your name"
                  />
                  <button
                    type="submit"
                    aria-label="Save name"
                    onMouseDown={(e) => e.preventDefault()}
                    className="cursor-pointer rounded p-1 text-[#e6c687] hover:bg-[#e6c687]/10"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-[#f7f3eb]">
                    {self?.name ?? 'Connecting...'}
                  </span>
                  <span className="text-[11px] text-[#f7f3eb]/45">You</span>
                  {self && (
                    <button
                      type="button"
                      onClick={startEditing}
                      aria-label="Edit your display name"
                      className="cursor-pointer rounded p-1 text-[#f7f3eb]/45 transition-colors hover:bg-[#f7f3eb]/8 hover:text-[#e6c687]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              <p className="mt-0.5 truncate text-xs text-[#f7f3eb]/55 font-mono tabular-nums">
                {self
                  ? `${formatTimezoneCity(self.timezone)} · ${formatLocalClock(serverNow, self.timezone)}`
                  : 'Joining shared room'}
              </p>
            </div>
          </div>
        </div>

        {/* Slot 2: Partner */}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/58 px-4 py-3.5 backdrop-blur-sm">
          {partner ? (
            <div className="flex min-w-0 items-center gap-3.5">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-medium"
                style={{
                  borderColor: `${partner.color}66`,
                  color: partner.color,
                  backgroundColor: `${partner.color}14`,
                }}
                aria-hidden="true"
              >
                {getInitials(partner.name)}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-[#f7f3eb]">
                    {partner.name}
                  </span>
                  <span className="text-[11px] text-[#f7f3eb]/48">
                    {partner.connected ? 'Watching live' : 'Away'}
                  </span>
                </div>

                <p className="mt-0.5 truncate text-xs text-[#f7f3eb]/55 font-mono tabular-nums">
                  {formatTimezoneCity(partner.timezone)} · {formatLocalClock(serverNow, partner.timezone)}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex w-full items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#f7f3eb]/82">
                  Waiting for your partner
                </p>
                <p className="mt-0.5 truncate text-xs text-[#f7f3eb]/48">
                  Share the link so both screens join this room
                </p>
              </div>
              <button
                type="button"
                onClick={onCopyLink}
                className="cursor-pointer shrink-0 whitespace-nowrap rounded-md border border-[#e6c687]/35 px-3 py-1.5 text-xs font-medium text-[#e6c687] transition-colors hover:border-[#e6c687] hover:bg-[#e6c687]/10"
              >
                Invite
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
