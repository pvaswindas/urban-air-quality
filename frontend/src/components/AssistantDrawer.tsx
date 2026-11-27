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
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
}

/**
 * Grounded conversational assistant modal (desktop) / bottom sheet (mobile).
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
}: AssistantDrawerProps) {
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [locallySavedIds, setLocallySavedIds] = useState<Record<string, boolean>>(
    {},
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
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

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuestion(inputText);
  };

  const handleSaveCard = async (msgId: string, plan: SavedAssistantPlan) => {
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-slate-900 shadow-2xl sm:max-h-[84vh] sm:max-w-xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-teal-500/15 text-teal-300">
              <Sparkles aria-hidden="true" className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="assistant-drawer-title"
                className="text-base font-semibold text-slate-100"
              >
                Ask VayuSaathi
              </h2>
              <p className="truncate text-xs text-slate-400">
                {locationLabel} · {dayType === 'weekend' ? 'Weekend' : 'Weekday'}{' '}
                context
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-white/25 hover:text-white"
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
            <div className="space-y-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
              <p className="text-sm leading-relaxed text-slate-200">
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
                    className="min-h-[36px] rounded-full border border-teal-400/25 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-200 transition hover:bg-teal-500/20"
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
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-teal-400 px-3.5 py-2.5 text-sm font-medium text-slate-950">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const plan = msg.suggestedPlan ?? null;
            const saved = plan ? isPlanAlreadySaved(msg.id, plan) : false;

            return (
              <div key={msg.id} className="space-y-3">
                <div className="rounded-2xl rounded-tl-md border border-white/10 bg-slate-950/65 p-4 text-sm leading-relaxed text-slate-100">
                  <p className="whitespace-pre-line">{msg.content}</p>
                </div>

                {plan && (
                  <div className="rounded-2xl border border-teal-400/25 bg-teal-500/[0.06] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full border border-teal-400/30 bg-teal-500/15 px-2.5 py-0.5 text-xs font-medium text-teal-200">
                        {plan.day_scope === 'tomorrow' ? 'Tomorrow' : 'Today'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Clock aria-hidden="true" className="h-3.5 w-3.5 text-teal-300" />
                          {plan.time_window}
                        </span>
                        {plan.member_name && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-slate-200">
                            <User aria-hidden="true" className="h-3 w-3 text-teal-300" />
                            {plan.member_name}
                          </span>
                        )}
                        {plan.location_name && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <MapPin aria-hidden="true" className="h-3 w-3" />
                            {plan.location_name}
                          </span>
                        )}
                      </div>
                    </div>

                    <h3 className="mt-2.5 text-sm font-semibold text-slate-100">
                      {plan.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-200">
                      {plan.action}
                    </p>

                    {plan.trade_off && (
                      <div className="mt-2.5 rounded-xl border border-amber-400/20 bg-amber-500/[0.07] px-3 py-2 text-xs text-amber-100/90">
                        <span className="font-semibold text-amber-200">
                          Practical trade-off:{' '}
                        </span>
                        {plan.trade_off}
                      </div>
                    )}

                    <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
                      <span className="font-semibold text-slate-100">
                        Direct health impact:{' '}
                      </span>
                      {plan.direct_impact}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={saved || savingId === msg.id}
                        onClick={() => void handleSaveCard(msg.id, plan)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          saved
                            ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            : 'bg-teal-400 text-slate-950 hover:bg-teal-300 disabled:opacity-60'
                        }`}
                      >
                        {saved ? (
                          <>
                            <BookmarkCheck aria-hidden="true" className="h-4 w-4" />
                            <span>Saved</span>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus aria-hidden="true" className="h-4 w-4" />
                            <span>
                              {savingId === msg.id ? 'Saving...' : 'Save to Day Plan'}
                            </span>
                          </>
                        )}
                      </button>

                      {saved && (
                        <button
                          type="button"
                          onClick={onViewDayPlan}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-medium text-slate-100 transition hover:border-teal-400/40 hover:text-teal-200"
                        >
                          <span>View in Day Plan</span>
                          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {isLast && msg.followUps && msg.followUps.length > 0 && !isSending && (
                  <div className="flex flex-wrap gap-2">
                    {msg.followUps.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => void submitQuestion(chip)}
                        className="min-h-[34px] rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-200 transition hover:border-teal-400/40 hover:bg-teal-500/10 hover:text-teal-200"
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
            <div className="space-y-2 rounded-2xl border border-white/10 bg-slate-950/60 p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-teal-300">
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5 animate-pulse" />
                <span>Checking live air &amp; routine timings...</span>
              </div>
              <div className="h-3 w-5/6 animate-pulse rounded-full bg-white/10" />
              <div className="h-3 w-2/3 animate-pulse rounded-full bg-white/10" />
            </div>
          )}

          {errorMessage && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}
        </div>

        {/* Sticky Input Footer */}
        <div className="border-t border-white/10 bg-slate-900/95 px-4 py-3 sm:px-5">
          <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(event) => setInputText(event.target.value)}
              placeholder="Ask a follow-up or adjust a routine..."
              aria-label="Follow-up message"
              disabled={isSending}
              className="min-h-[44px] min-w-0 flex-1 rounded-2xl border border-white/10 bg-slate-950/75 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 transition focus:border-teal-400/50 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isSending || inputText.trim().length < 2}
              aria-label="Send message"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl bg-teal-400 px-4 text-slate-950 transition hover:bg-teal-300 disabled:opacity-45"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
            </button>
          </form>
          <p className="mt-2 text-center text-[11px] text-slate-500">
            Not medical advice. Guidance reflects local air quality &amp; saved
            routines.
          </p>
        </div>
      </div>
    </div>
  );
}
