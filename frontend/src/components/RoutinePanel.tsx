import type { PlanResponse, RiskLevelType } from '../types/conditions';

interface RoutinePanelProps {
  plan: PlanResponse;
}

const RISK_STYLES: Record<RiskLevelType, string> = {
  low: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  moderate: 'border-amber-200 bg-amber-50 text-amber-900',
  high: 'border-orange-300 bg-orange-50 text-orange-950',
  severe: 'border-rose-300 bg-rose-50 text-rose-950',
};

/**
 * Renders the grounded daily routine blocks, indoor actions, myth-busters,
 * emergency numbers, and model provenance badge.
 */
export function RoutinePanel({ plan }: RoutinePanelProps): JSX.Element {
  return (
    <section
      aria-labelledby="routine-heading"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="routine-heading"
          className="text-base font-semibold text-slate-900 sm:text-lg"
        >
          Your safe daily routine
        </h2>
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-700">
          {plan.is_ai_fallback
            ? `Fallback: ${plan.model_used}`
            : `Grounded: ${plan.model_used}`}
        </span>
      </div>

      <p className="rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">
        {plan.summary}
      </p>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Time-slotted routine
        </h3>
        <div className="grid grid-cols-1 gap-3">
          {plan.routine_blocks.map((block) => (
            <div
              key={`${block.time_label}-${block.activity}`}
              className="rounded-lg border border-slate-200 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-700">
                  {block.time_label}
                </span>
                <div className="flex items-center gap-2">
                  {block.mask_required && (
                    <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-medium text-white">
                      N95 required
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-semibold uppercase ${RISK_STYLES[block.risk_level]}`}
                  >
                    {block.risk_level} risk
                  </span>
                </div>
              </div>
              <p className="mt-1.5 text-sm font-semibold text-slate-900">
                {block.activity}
              </p>
              <p className="mt-1 text-sm text-slate-700">{block.action}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Indoor actions
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            {plan.indoor_actions.map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Myth-busters
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            {plan.myth_busters.map((myth) => (
              <li key={myth}>{myth}</li>
            ))}
          </ul>
        </div>
      </div>

      {plan.emergency_triggers.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950">
          <h3 className="font-semibold">
            Emergency triggers &amp; Indian helplines
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs sm:text-sm">
            {plan.emergency_triggers.map((trigger) => (
              <li key={trigger}>{trigger}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-slate-500">{plan.disclaimer}</p>
    </section>
  );
}
