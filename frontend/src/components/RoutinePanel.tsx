import { useState } from 'react';
import type { PlanResponse, RiskLevelType } from '../types/conditions';

interface RoutinePanelProps {
  plan: PlanResponse;
  displayName: string;
  selectedMemberFilter?: string | null;
  hasCustomRoutines?: boolean;
}

const RISK_STYLES: Record<RiskLevelType, string> = {
  low: 'status-badge-good',
  moderate: 'status-badge-moderate',
  high: 'status-badge-poor',
  severe: 'status-badge-severe',
};

function extractPhoneHref(entry: string): string | null {
  const match = /\b(1800-\d{3}-\d{3,4}|112|108|102|100)\b/.exec(entry);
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
 * checklist, and clickable Indian emergency numbers.
 */
export function RoutinePanel({
  plan,
  displayName,
  selectedMemberFilter = null,
  hasCustomRoutines = false,
}: RoutinePanelProps): JSX.Element {
  const [completedSlots, setCompletedSlots] = useState<Record<string, boolean>>(
    {},
  );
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

  const greeting =
    displayName.trim() !== ''
      ? `Safe routine for ${displayName.trim()}`
      : hasCustomRoutines
        ? 'Your schedule guidance'
        : 'Your safe daily routine';

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="routine-heading"
        className="rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="routine-heading"
            className="font-display text-base font-bold text-ink sm:text-lg"
          >
            {greeting}
          </h2>
          <button
            type="button"
            onClick={() => void handleCopyBrief()}
            className="rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-xs font-semibold text-accent-text transition hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {copiedBrief ? 'Copied!' : 'Copy safety brief'}
          </button>
        </div>

        <p className="mt-3 rounded-xl border border-line bg-elevated/60 p-3.5 text-sm leading-relaxed text-ink">
          {plan.summary}
        </p>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Daily safety checklist</span>
            <span className="font-mono font-semibold text-accent-text">
              {completedCount}/{totalBlocks} completed ({progressPct}%)
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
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
                className={`rounded-2xl border p-3.5 transition ${
                  checked
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : 'border-line bg-elevated/50 hover:border-ink-muted/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSlot(slotKey)}
                      className="h-4 w-4 rounded border-line bg-surface accent-[var(--accent-bg)]"
                    />
                    <span className="font-mono text-xs font-semibold text-accent-text">
                      {block.time_label}
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    {block.member_name !== undefined &&
                      block.member_name !== null &&
                      block.member_name.trim() !== '' && (
                        <span className="rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent-text">
                          {block.member_name}
                        </span>
                      )}
                    {block.mask_required && (
                      <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-accent-ink">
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
                    checked ? 'text-ink-muted line-through' : 'text-ink'
                  }`}
                >
                  {block.activity}
                </p>
                <p className="mt-1 text-sm text-ink-muted">{block.action}</p>
                {block.trade_off !== undefined &&
                  block.trade_off !== null &&
                  block.trade_off !== '' && (
                    <p className="status-badge-moderate mt-2 rounded-xl border px-3 py-2 text-xs leading-relaxed">
                      <strong className="font-semibold">
                        How to manage &amp; cleaner option:
                      </strong>{' '}
                      {block.trade_off}
                    </p>
                  )}
                {block.why_it_matters !== undefined &&
                  block.why_it_matters !== null &&
                  block.why_it_matters !== '' && (
                    <p className="mt-1.5 text-xs text-accent-text">
                      <strong className="font-semibold">Direct impact:</strong>{' '}
                      {block.why_it_matters}
                    </p>
                  )}
              </div>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="indoor-defense-heading"
        className="rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <h3
          id="indoor-defense-heading"
          className="font-display text-base font-semibold text-ink"
        >
          Indoor defense
        </h3>
        <ul className="mt-3 space-y-2.5 text-sm text-ink-muted">
          {plan.indoor_actions.map((action) => (
            <li
              key={action}
              className="flex items-start gap-2.5 rounded-xl border border-line bg-elevated/50 p-3 text-ink"
            >
              <span aria-hidden="true" className="mt-0.5 text-accent-text">
                ●
              </span>
              <span>{action}</span>
            </li>
          ))}
        </ul>
      </section>

      {plan.emergency_triggers.length > 0 && (
        <section
          aria-labelledby="emergency-heading"
          className="status-badge-severe rounded-3xl border p-5"
        >
          <h3
            id="emergency-heading"
            className="font-display text-base font-semibold"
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
                  className="inline-flex items-center rounded-xl border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold transition hover:bg-rose-500/30"
                >
                  {linkLabel}
                </a>
              ) : (
                <p key={entry} className="w-full text-sm">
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
