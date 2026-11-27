import { ArrowUpRight, MessageSquare, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';

interface AssistantBarProps {
  isSoloMode: boolean;
  locationName: string;
  onOpenAssistant: (initialPrompt?: string) => void;
}

const SOLO_CHIPS = [
  'Best walk time today?',
  'Should I skip my run?',
  'Compare today vs tomorrow',
];

const FAMILY_CHIPS = [
  "Shift kids' outdoor play?",
  'Best walk time for parents?',
  'Compare today vs tomorrow',
];

/**
 * Calm top-of-view conversational assistant prompt bar with adaptive quick chips.
 */
export function AssistantBar({
  isSoloMode,
  locationName,
  onOpenAssistant,
}: AssistantBarProps) {
  const [draft, setDraft] = useState('');
  const chips = isSoloMode ? SOLO_CHIPS : FAMILY_CHIPS;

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
      className="rounded-3xl border border-teal-400/20 bg-gradient-to-br from-slate-900/90 via-slate-900/75 to-teal-950/35 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300">
            <Sparkles aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium text-slate-100">
              Ask about today&apos;s plans
            </p>
            <p className="text-xs text-slate-400">
              Grounded in {locationName} live air &amp; your schedule
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenAssistant()}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-teal-400/35 hover:bg-teal-500/10"
        >
          <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
          <span>Open chat</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={
            isSoloMode
              ? 'e.g., Can I go for a 5 PM run instead of morning?'
              : "e.g., Should we move Riya's outdoor play tomorrow?"
          }
          aria-label="Ask VayuSaathi a question"
          className="min-h-[42px] min-w-0 flex-1 rounded-2xl border border-white/10 bg-slate-950/70 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-400/50 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-2xl bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-300"
        >
          <span>Ask</span>
          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => onOpenAssistant(chip)}
            className="min-h-[34px] rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-teal-200"
          >
            {chip}
          </button>
        ))}
      </div>
    </section>
  );
}
