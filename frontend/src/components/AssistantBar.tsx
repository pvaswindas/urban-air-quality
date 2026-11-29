import { ArrowUpRight, MessageSquare, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';

interface AssistantBarProps {
  isSoloMode: boolean;
  locationName: string;
  primaryMemberName?: string | null;
  onOpenAssistant: (initialPrompt?: string) => void;
}

const SOLO_CHIPS = [
  'Best walk time today?',
  'Should I skip my run?',
  'Compare today vs tomorrow',
];

/**
 * Compact top-of-view conversational assistant bar with live city context
 * and a horizontal scrollable row of quick chips.
 */
export function AssistantBar({
  isSoloMode,
  locationName,
  primaryMemberName = null,
  onOpenAssistant,
}: AssistantBarProps): JSX.Element {
  const [draft, setDraft] = useState('');
  const cleanCity = locationName.trim() !== '' ? locationName.trim() : 'your area';
  const cleanMember =
    primaryMemberName !== null && primaryMemberName.trim() !== ''
      ? primaryMemberName.trim()
      : null;

  const chips = isSoloMode
    ? SOLO_CHIPS
    : cleanMember !== null
      ? [
          `Shift ${cleanMember}'s outdoor time?`,
          `Best walk time in ${cleanCity}?`,
          'Compare today vs tomorrow',
        ]
      : [
          "Shift kids' outdoor play?",
          'Best walk time for parents?',
          'Compare today vs tomorrow',
        ];

  const placeholder =
    cleanMember !== null
      ? `Ask about ${cleanMember}'s routine...`
      : `Ask about ${cleanCity} or your day...`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) {
      onOpenAssistant();
      return;
    }
    setDraft('');
    onOpenAssistant(cleaned);
  };

  return (
    <section
      aria-label="Ask VayuSaathi assistant"
      className="min-w-0 max-w-full rounded-2xl border border-teal-400/20 bg-gradient-to-br from-slate-900/90 via-slate-900/75 to-teal-950/35 p-3 sm:rounded-3xl sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-teal-300"
          />
          <p className="truncate text-xs font-semibold text-slate-100 sm:text-sm">
            Ask about today&apos;s plans
          </p>
          <span
            aria-hidden="true"
            className="hidden text-slate-500 sm:inline"
          >
            ·
          </span>
          <span className="truncate text-[11px] font-medium text-teal-300/90">
            Live for {cleanCity}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenAssistant()}
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-teal-400/35 hover:bg-teal-500/10"
        >
          <MessageSquare
            aria-hidden="true"
            className="h-3 w-3 text-teal-300"
          />
          <span>Open chat</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-2 flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={placeholder}
          aria-label="Ask VayuSaathi a question"
          className="min-h-[40px] min-w-0 flex-1 rounded-full border border-white/10 bg-slate-950/70 px-3.5 py-1.5 text-sm text-slate-100 placeholder-slate-400 transition focus:border-teal-400/50 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full bg-teal-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-300"
        >
          <span>Ask</span>
          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => onOpenAssistant(chip)}
            className="min-h-[32px] max-w-full rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-left text-xs font-medium text-slate-200 transition hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-teal-200"
          >
            {chip}
          </button>
        ))}
      </div>
    </section>
  );
}
