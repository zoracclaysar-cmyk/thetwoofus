import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { Wish } from '../shared/types';

interface SharedWishesPanelProps {
  wishes: Wish[];
  clientId: string;
  onCreateWish: (text: string) => boolean;
  onDeleteWish: (wishId: string) => void;
}

export function SharedWishesPanel({
  wishes,
  clientId,
  onCreateWish,
  onDeleteWish,
}: SharedWishesPanelProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setError('Write a short wish or memory before posting.');
      return;
    }
    const sent = onCreateWish(trimmed);
    if (!sent) {
      setError('Still connecting to the room. Please try again in a moment.');
      return;
    }
    setError(null);
    setText('');
  };

  const formatTime = (ts: number) =>
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ts));

  return (
    <section
      aria-label="Shared wishes for 2027"
      className="mx-auto w-full max-w-2xl"
    >
      <div className="mb-6 text-center">
        <h2 className="font-display-lining text-3xl font-medium tracking-tight text-[#f7f3eb] sm:text-4xl">
          Shared Wishes for 2027
        </h2>
        <p className="mt-2 text-sm text-[#f7f3eb]/62">
          Notes left here appear live on both screens as a keepsake for the year ahead.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-[#f7f3eb]/12 bg-[#131720]/70 p-4 backdrop-blur-sm sm:p-5"
      >
        <label
          htmlFor="wish-input"
          className="block text-xs font-medium tracking-[0.14em] text-[#e6c687]/90 uppercase"
        >
          Add a note for both of you
        </label>
        <textarea
          id="wish-input"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          rows={3}
          maxLength={220}
          placeholder="Here is to more quiet mornings, new cities, and watching the next year begin together..."
          className="mt-2.5 w-full resize-none rounded-md border border-[#f7f3eb]/14 bg-[#0b0d12]/80 px-3.5 py-2.5 text-sm leading-relaxed text-[#f7f3eb] placeholder:text-[#f7f3eb]/32 focus:border-[#e6c687]/70 focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 text-xs">
            {error ? (
              <span role="alert" className="text-[#d89a8a]">
                {error}
              </span>
            ) : (
              <span className="font-mono text-[#f7f3eb]/45 tabular-nums">
                {text.length} / 220
              </span>
            )}
          </div>

          <button
            type="submit"
            className="cursor-pointer rounded-md bg-[#e6c687] px-5 py-2 text-sm font-semibold whitespace-nowrap text-[#0b0d12] transition-colors hover:bg-[#f0dbb0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e6c687]"
          >
            Post Wish
          </button>
        </div>
      </form>

      <div className="mt-8">
        {wishes.length === 0 ? (
          <div className="border-y border-[#f7f3eb]/10 py-10 text-center">
            <p className="font-display-lining text-xl italic text-[#f7f3eb]/68">
              No wishes yet
            </p>
            <p className="mt-1.5 text-xs text-[#f7f3eb]/48">
              Write the first note to start your shared 2027 time capsule.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#f7f3eb]/10 border-y border-[#f7f3eb]/10" data-testid="wish-list">
            {wishes.map((wish) => {
              const isMine = wish.authorId === clientId;
              return (
                <li key={wish.id} className="flex items-start justify-between gap-4 py-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-display-lining text-xl leading-snug text-[#f7f3eb] sm:text-2xl">
                      “{wish.text}”
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-xs text-[#f7f3eb]/52">
                      <span
                        className="font-medium"
                        style={{ color: wish.authorColor }}
                      >
                        {wish.authorName}
                      </span>
                      <span aria-hidden="true" className="text-[#f7f3eb]/25">·</span>
                      <span className="font-mono tabular-nums">{formatTime(wish.createdAt)}</span>
                    </div>
                  </div>

                  {isMine && (
                    <button
                      type="button"
                      onClick={() => onDeleteWish(wish.id)}
                      aria-label={`Delete wish "${wish.text.slice(0, 24)}"`}
                      className="cursor-pointer shrink-0 rounded p-2 text-[#f7f3eb]/38 transition-colors hover:bg-[#f7f3eb]/8 hover:text-[#d89a8a]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
