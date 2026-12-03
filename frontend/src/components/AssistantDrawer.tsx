import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Clock,
  MapPin,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { sendAssistantChat } from '../lib/api';
import type {
  ChatTurn,
  LanguageType,
  PlanDayType,
  SavedAssistantPlan,
} from '../types/conditions';

interface AssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialPrompt: string | null;
  onClearInitialPrompt: () => void;
  locationLabel: string;
  activeCity?: string;
  activeLat?: number;
  activeLon?: number;
  dayType: PlanDayType;
  language: LanguageType;
  isSoloMode: boolean;
  savedPlans: SavedAssistantPlan[];
  onSavePlan: (plan: SavedAssistantPlan) => Promise<void>;
  onViewDayPlan: () => void;
  getAuthHeaders: () => Promise<Record<string, string>>;
}

interface MessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedPlan?: SavedAssistantPlan | null;
  followUps?: string[];
  responseSource?: 'llm' | 'fallback' | null;
}

/**
 * Grounded conversational assistant overlay:
 * - Desktop (md+): 400px right-side slide-over drawer.
 * - Mobile (< md): 85dvh rounded bottom sheet with backdrop scrim.
 */
export function AssistantDrawer({
  isOpen,
  onClose,
  initialPrompt,
  onClearInitialPrompt,
  locationLabel,
  activeCity,
  activeLat,
  activeLon,
  dayType,
  language,
  isSoloMode,
  savedPlans,
  onSavePlan,
  onViewDayPlan,
  getAuthHeaders,
}: AssistantDrawerProps): JSX.Element | null {
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [locallySavedIds, setLocallySavedIds] = useState<
    Record<string, boolean>
  >({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSubmittedPromptRef = useRef<string | null>(null);

  const defaultPrompts = isSoloMode
    ? [
        'Best walk time today?',
        'Should I skip my run?',
        'Compare today vs tomorrow',
      ]
    : [
        "Shift kids' outdoor play?",
        'Best walk time for parents?',
        'Compare today vs tomorrow',
      ];

  const isPlanAlreadySaved = useCallback(
    (msgId: string, plan: SavedAssistantPlan): boolean => {
      if (locallySavedIds[msgId]) {
        return true;
      }
      return savedPlans.some(
        (existing) =>
          existing.title === plan.title &&
          existing.time_window === plan.time_window &&
          existing.day_scope === plan.day_scope,
      );
    },
    [locallySavedIds, savedPlans],
  );

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const cleaned = rawQuestion.trim();
      if (cleaned.length < 2 || isSending) {
        return;
      }
      setErrorMessage(null);
      setInputText('');

      const userMsgId = `user-${Date.now()}`;
      const historyPayload: ChatTurn[] = messages.slice(-6).map((item) => ({
        role: item.role,
        content: item.content,
      }));

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', content: cleaned },
      ]);
      setIsSending(true);

      try {
        const headers = await getAuthHeaders();
        const response = await sendAssistantChat(
          {
            message: cleaned,
            history: historyPayload,
            city: activeCity,
            lat: activeLat,
            lon: activeLon,
            day_type: dayType,
            language,
          },
          headers,
        );
        const assistantMsgId = `assistant-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: assistantMsgId,
            role: 'assistant',
            content: response.reply,
            suggestedPlan: response.suggested_plan,
            followUps: response.follow_up_prompts,
            responseSource: response.response_source ?? null,
          },
        ]);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Could not reach the assistant right now. Please try again.',
        );
      } finally {
        setIsSending(false);
      }
    },
    [
      activeCity,
      activeLat,
      activeLon,
      dayType,
      getAuthHeaders,
      isSending,
      language,
      messages,
    ],
  );

  useEffect(() => {
    if (!isOpen) {
      lastSubmittedPromptRef.current = null;
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    if (
      initialPrompt &&
      initialPrompt.trim().length >= 2 &&
      lastSubmittedPromptRef.current !== initialPrompt
    ) {
      lastSubmittedPromptRef.current = initialPrompt;
      onClearInitialPrompt();
      void submitQuestion(initialPrompt);
    }
  }, [initialPrompt, isOpen, onClearInitialPrompt, submitQuestion]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending]);

  if (!isOpen) {
    return null;
  }

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitQuestion(inputText);
  };

  const handleSaveCard = async (
    msgId: string,
    plan: SavedAssistantPlan,
  ): Promise<void> => {
    if (savingId) {
      return;
    }
    setSavingId(msgId);
    try {
      await onSavePlan(plan);
      setLocallySavedIds((prev) => ({ ...prev, [msgId]: true }));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save plan to Day Plan.',
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="assistant-drawer-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-stretch md:justify-end"
    >
      <div className="flex h-[85dvh] max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-line bg-card text-ink shadow-2xl md:h-full md:max-h-none md:w-[400px] md:max-w-[400px] md:rounded-none md:rounded-l-3xl md:border-l md:border-t-0">
        {/* Mobile drag handle */}
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-ink-muted/30 md:hidden"
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent/15 text-accent-text">
              <Sparkles aria-hidden="true" className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="assistant-drawer-title"
                className="font-display text-base font-bold text-ink"
              >
                Ask VayuSaathi
              </h2>
              <p className="truncate text-xs text-ink-muted">
                {locationLabel} · {dayType === 'weekend' ? 'Weekend' : 'Weekday'}{' '}
                context
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-line bg-elevated/70 text-ink-muted transition hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Conversation Feed */}
        <div
          ref={scrollRef}
          className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-5"
        >
          {messages.length === 0 && !isSending && (
            <div className="space-y-4 rounded-2xl border border-line bg-elevated/60 p-4">
              <p className="text-sm leading-relaxed text-ink">
                Ask how today&apos;s air or tomorrow&apos;s shift affects{' '}
                {isSoloMode ? 'your routine' : 'your household'}. I can compare
                time windows and create a saveable adjustment for your Day Plan.
              </p>
              <div className="flex flex-wrap gap-2">
                {defaultPrompts.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void submitQuestion(chip)}
                    className="min-h-[36px] rounded-full border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/60 hover:bg-accent/10 hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, index) => {
            const isLast = index === messages.length - 1;
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-sm font-medium text-accent-ink">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const suggested = msg.suggestedPlan ?? null;
            const saved = suggested
              ? isPlanAlreadySaved(msg.id, suggested)
              : false;

            return (
              <div key={msg.id} className="space-y-3">
                <div className="rounded-2xl rounded-tl-md border border-line bg-elevated/65 p-4 text-sm leading-relaxed text-ink">
                  {msg.responseSource === 'fallback' && (
                    <div className="mb-2">
                      <span className="inline-flex items-center rounded-full border border-line bg-card px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Quick offline guide
                      </span>
                    </div>
                  )}
                  <p className="whitespace-pre-line">{msg.content}</p>
                </div>

                {suggested && (
                  <div className="rounded-2xl border border-accent/35 bg-accent/[0.08] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                        {suggested.day_scope === 'tomorrow'
                          ? 'Tomorrow'
                          : 'Today'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-accent-text"
                          />
                          {suggested.time_window}
                        </span>
                        {suggested.member_name && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-ink">
                            <User
                              aria-hidden="true"
                              className="h-3 w-3 text-accent-text"
                            />
                            {suggested.member_name}
                          </span>
                        )}
                        {suggested.location_name && (
                          <span className="inline-flex items-center gap-1 text-ink-muted">
                            <MapPin aria-hidden="true" className="h-3 w-3" />
                            {suggested.location_name}
                          </span>
                        )}
                      </div>
                    </div>

                    <h3 className="mt-2.5 font-display text-sm font-semibold text-ink">
                      {suggested.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink">
                      {suggested.action}
                    </p>

                    {suggested.trade_off && (
                      <div className="mt-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-ink">
                        <span className="font-semibold text-accent-text">
                          Practical trade-off:{' '}
                        </span>
                        {suggested.trade_off}
                      </div>
                    )}

                    <div className="mt-2 rounded-xl border border-line bg-card/80 px-3 py-2 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">
                        Direct health impact:{' '}
                      </span>
                      {suggested.direct_impact}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={saved || savingId === msg.id}
                        onClick={() => void handleSaveCard(msg.id, suggested)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                          saved
                            ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                            : 'bg-accent text-accent-ink hover:brightness-105 disabled:opacity-60'
                        }`}
                      >
                        {saved ? (
                          <>
                            <BookmarkCheck
                              aria-hidden="true"
                              className="h-4 w-4"
                            />
                            <span>Saved</span>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus
                              aria-hidden="true"
                              className="h-4 w-4"
                            />
                            <span>
                              {savingId === msg.id
                                ? 'Saving...'
                                : 'Save to Day Plan'}
                            </span>
                          </>
                        )}
                      </button>

                      {saved && (
                        <button
                          type="button"
                          onClick={onViewDayPlan}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <span>View in Day Plan</span>
                          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {isLast &&
                  msg.followUps &&
                  msg.followUps.length > 0 &&
                  !isSending && (
                    <div className="flex flex-wrap gap-2">
                      {msg.followUps.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => void submitQuestion(chip)}
                          className="min-h-[34px] rounded-full border border-line bg-elevated/70 px-3 py-1 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            );
          })}

          {isSending && (
            <div className="space-y-2 rounded-2xl border border-line bg-elevated/60 p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-accent-text">
                <Sparkles
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-pulse"
                />
                <span>Checking live air &amp; routine timings...</span>
              </div>
              <div className="skeleton-shimmer h-3 w-5/6 rounded-full" />
              <div className="skeleton-shimmer h-3 w-2/3 rounded-full" />
            </div>
          )}

          {errorMessage && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-400">
              {errorMessage}
            </div>
          )}
        </div>

        {/* Sticky Input Footer */}
        <div className="border-t border-line bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(event) => setInputText(event.target.value)}
              placeholder="Ask a follow-up or adjust a routine..."
              aria-label="Follow-up message"
              disabled={isSending}
              className="min-h-[44px] min-w-0 flex-1 rounded-2xl border border-line bg-elevated px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted transition focus:border-accent focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isSending || inputText.trim().length < 2}
              aria-label="Send message"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl bg-accent px-4 text-accent-ink transition hover:brightness-105 disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
            </button>
          </form>
          <p className="mt-2 text-center text-[11px] text-ink-muted">
            Not medical advice. Guidance reflects local air quality &amp; saved
            routines.
          </p>
        </div>
      </div>
    </div>
  );
}
