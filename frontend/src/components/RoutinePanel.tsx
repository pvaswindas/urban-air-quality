import { useState } from 'react';
import type { PlanResponse, RiskLevelType } from '../types/conditions';

interface RoutinePanelProps {
  plan: PlanResponse;
  displayName: string;
  selectedMemberFilter?: string | null;
}

const RISK_STYLES: Record<RiskLevelType, string> = {
  low: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
  moderate: 'border-amber-400/30 bg-amber-500/15 text-amber-300',
  high: 'border-orange-400/40 bg-orange-500/15 text-orange-300',
  severe: 'border-rose-400/40 bg-rose-500/15 text-rose-300',
};

function getMythTeaser(fact: string): string {
  const lower = fact.toLowerCase();
  if (lower.includes('cloth') || lower.includes('surgical')) {
    return 'Myth: A cloth or surgical mask protects against winter smog.';
  }
  if (lower.includes('houseplant')) {
    return 'Myth: Indoor houseplants clean PM2.5 pollution from a room.';
  }
  if (lower.includes('bucket of water')) {
    return 'Myth: Placing a bucket of water beside a lit angithi absorbs CO.';
  }
  if (lower.includes('pulse oximeter')) {
    return 'Myth: A finger pulse oximeter detects carbon monoxide poisoning.';
  }
  return 'Tap to reveal the evidence-backed air & winter safety fact.';
}

function extractPhoneHref(entry: string): string | null {
  const match = /(\d{3,4}-\d{3}-\d{3}|\d{3})/.exec(entry);
  return match !== null ? `tel:${match[1].replace(/-/g, '')}` : null;
}

function buildSafetyBriefText(plan: PlanResponse): string {
  const { conditions } = plan;
  const whoText =
    conditions.naqi.who_pm25_multiple !== null
      ? `${conditions.naqi.who_pm25_multiple}x WHO 24h guideline`
      : 'WHO ratio unavailable';
  const bestWin = conditions.hourly_window.best_outdoor_window;
  const bestWindowText =
    bestWin !== null
      ? `${bestWin.start_time} to ${bestWin.end_time} (~${bestWin.avg_pm25} ug/m3)`
      : 'Prefer midday hours';
  const topAction =
    plan.routine_blocks[0]?.action ??
    plan.indoor_actions[0] ??
    conditions.safety.ventilation_guidance;

  return [
    `VayuSaathi Safety Brief — ${conditions.location.name}`,
    `CPCB NAQI: ${conditions.naqi.index} (${conditions.naqi.category}) | ${whoText}`,
    `Mask tier: ${conditions.safety.mask_tier.replace(/_/g, ' ')}`,
    `Best outdoor window: ${bestWindowText}`,
    `Top action: ${topAction}`,
    'Not medical advice. Consult a doctor for active symptoms or high-risk conditions.',
  ].join('\n');
}

/**
 * Interactive daily routine panel with check-off progress bar, indoor defense
 * checklist, 3D flip myth-buster cards, and clickable Indian emergency numbers.
 */
export function RoutinePanel({
  plan,
  displayName,
  selectedMemberFilter = null,
}: RoutinePanelProps): JSX.Element {
  const [completedSlots, setCompletedSlots] = useState<Record<string, boolean>>(
    {},
  );
  const [flippedMyths, setFlippedMyths] = useState<Record<number, boolean>>({});
  const [copiedBrief, setCopiedBrief] = useState<boolean>(false);

  const handleCopyBrief = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(buildSafetyBriefText(plan));
      setCopiedBrief(true);
      window.setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      setCopiedBrief(false);
    }
  };

  const visibleBlocks =
    selectedMemberFilter === null
      ? plan.routine_blocks
      : plan.routine_blocks.filter(
          (b) =>
            b.member_name === undefined ||
            b.member_name === null ||
            b.member_name === selectedMemberFilter,
        );

  const totalBlocks = visibleBlocks.length;
  const completedCount = visibleBlocks.filter(
    (b, idx) => Boolean(completedSlots[`${idx}-${b.time_label}`]),
  ).length;
  const progressPct =
    totalBlocks > 0 ? Math.round((completedCount / totalBlocks) * 100) : 0;

  const toggleSlot = (key: string): void => {
    setCompletedSlots((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleMyth = (idx: number): void => {
    setFlippedMyths((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const greeting =
    displayName.trim() !== ''
      ? `Safe routine for ${displayName.trim()}`
      : 'Your safe daily routine';

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="routine-heading"
        className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="routine-heading"
            className="text-base font-bold text-white sm:text-lg"
          >
            {greeting}
          </h2>
          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="rounded-full border border-teal-400/35 bg-teal-500/10 px-3 py-1 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            {copiedBrief ? 'Copied!' : 'Copy safety brief'}
          </button>
        </div>

        <p className="mt-3 rounded-xl border border-white/10 bg-slate-900/60 p-3.5 text-sm leading-relaxed text-slate-200">
          {plan.summary}
        </p>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Daily safety checklist</span>
            <span className="font-mono text-teal-300">
              {completedCount}/{totalBlocks} completed ({progressPct}%)
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-teal-400 to-emerald-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3">
          {visibleBlocks.map((block, idx) => {
            const slotKey = `${idx}-${block.time_label}`;
            const checked = Boolean(completedSlots[slotKey]);
            return (
              <div
                key={slotKey}
                className={`rounded-xl border p-3.5 transition ${
                  checked
                    ? 'border-emerald-400/30 bg-emerald-500/10'
                    : 'border-white/10 bg-slate-900/50 hover:border-white/20'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSlot(slotKey)}
                      className="h-4 w-4 rounded border-white/20 bg-slate-950 text-teal-400 focus:ring-teal-400"
                    />
                    <span className="font-mono text-xs font-semibold text-teal-300">
                      {block.time_label}
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    {block.member_name !== undefined &&
                      block.member_name !== null &&
                      block.member_name.trim() !== '' && (
                        <span className="rounded-full border border-teal-400/30 bg-teal-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                          {block.member_name}
                        </span>
                      )}
                    {block.mask_required && (
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-950">
                        N95 required
                      </span>
                    )}
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${RISK_STYLES[block.risk_level]}`}
                    >
                      {block.risk_level}
                    </span>
                  </div>
                </div>

                <p
                  className={`mt-2 text-sm font-semibold ${
                    checked ? 'text-slate-400 line-through' : 'text-white'
                  }`}
                >
                  {block.activity}
                </p>
                <p className="mt-1 text-sm text-slate-300">{block.action}</p>
                {block.trade_off !== undefined &&
                  block.trade_off !== null &&
                  block.trade_off !== '' && (
                    <p className="mt-2 rounded-lg border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100">
                      <strong className="font-semibold text-amber-200">
                        Practical trade-off:
                      </strong>{' '}
                      {block.trade_off}
                    </p>
                  )}
                {block.why_it_matters !== undefined &&
                  block.why_it_matters !== null &&
                  block.why_it_matters !== '' && (
                    <p className="mt-1.5 text-xs text-teal-300/90">
                      <strong className="font-semibold">Direct impact:</strong>{' '}
                      {block.why_it_matters}
                    </p>
                  )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="indoor-defense-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          <h3
            id="indoor-defense-heading"
            className="text-base font-semibold text-white"
          >
            Indoor defense
          </h3>
          <ul className="mt-3 space-y-2.5 text-sm text-slate-300">
            {plan.indoor_actions.map((action) => (
              <li
                key={action}
                className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-slate-900/50 p-3"
              >
                <span aria-hidden="true" className="mt-0.5 text-teal-400">
                  ●
                </span>
                <span>{action}</span>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="myth-busters-heading"
          className="surface-card rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <h3
              id="myth-busters-heading"
              className="text-base font-semibold text-white"
            >
              Myth-busters
            </h3>
            <span className="text-xs text-slate-400">Tap a card to flip</span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3">
            {plan.myth_busters.map((fact, idx) => {
              const isFlipped = Boolean(flippedMyths[idx]);
              return (
                <button
                  key={fact}
                  type="button"
                  onClick={() => toggleMyth(idx)}
                  aria-pressed={isFlipped}
                  className="perspective-1000 group relative min-h-[96px] w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
                >
                  <div
                    className={`preserve-3d relative h-full min-h-[96px] w-full transition-transform duration-500 ${
                      isFlipped ? 'rotate-y-180' : ''
                    }`}
                  >
                    <div className="backface-hidden flex h-full min-h-[96px] flex-col justify-between rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                        Common myth · Tap to check
                      </span>
                      <p className="mt-1 text-sm font-medium text-white">
                        {getMythTeaser(fact)}
                      </p>
                    </div>

                    <div className="backface-hidden rotate-y-180 absolute inset-0 flex h-full min-h-[96px] flex-col justify-between rounded-xl border border-teal-400/30 bg-teal-950/80 p-3.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-300">
                        Evidence-backed fact
                      </span>
                      <p className="mt-1 text-xs leading-relaxed text-slate-100 sm:text-sm">
                        {fact}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {plan.emergency_triggers.length > 0 && (
        <section
          aria-labelledby="emergency-heading"
          className="rounded-2xl border border-rose-500/35 bg-rose-950/40 p-5 backdrop-blur-md"
        >
          <h3
            id="emergency-heading"
            className="text-base font-semibold text-rose-200"
          >
            Emergency triggers &amp; Indian helplines
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {plan.emergency_triggers.map((entry) => {
              const telHref = extractPhoneHref(entry);
              const linkLabel = entry.trim().toLowerCase().startsWith('call ')
                ? entry
                : `Call ${entry}`;
              return telHref !== null ? (
                <a
                  key={entry}
                  href={telHref}
                  className="inline-flex items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35"
                >
                  {linkLabel}
                </a>
              ) : (
                <p
                  key={entry}
                  className="w-full text-sm text-rose-100/90"
                >
                  {entry}
                </p>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
