import type { SafetyFlags, WeatherSnapshot } from '../types/conditions';

interface SafetyCardsProps {
  safety: SafetyFlags;
  weather: WeatherSnapshot;
}

const MASK_LABELS: Record<SafetyFlags['mask_tier'], string> = {
  none: 'No mask required for general public',
  optional_sensitive: 'N95 optional for sensitive groups',
  n95_recommended: 'Well-fitted N95 / FFP2 recommended outdoors',
  n95_mandatory: 'Fitted N95 / FFP2 mandatory outdoors',
};

/**
 * Displays deterministic safety cards for respiratory protection,
 * cross-ventilation, and cold-wave / carbon monoxide alerts.
 */
export function SafetyCards({
  safety,
  weather,
}: SafetyCardsProps): JSX.Element {
  const showColdOrCoBanner =
    safety.cold_alert !== 'none' || safety.co_heating_warning;

  return (
    <section
      aria-labelledby="safety-cards-heading"
      className="space-y-4"
    >
      <h2
        id="safety-cards-heading"
        className="text-base font-semibold text-slate-900 sm:text-lg"
      >
        Deterministic safety guardrails
      </h2>

      {showColdOrCoBanner && (
        <div
          role="alert"
          className="rounded-xl border-2 border-rose-600 bg-rose-50 p-4 text-rose-950 shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-rose-700 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">
              {safety.cold_alert === 'severe_cold'
                ? 'Severe cold & CO alert'
                : 'Cold & CO heating warning'}
            </span>
            <span className="text-xs font-medium text-rose-900">
              Temp {weather.temp_c}°C (feels like {weather.feels_like_c}°C)
            </span>
          </div>
          {safety.co_safety_notes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-900">
              {safety.co_safety_notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-900">
            Mask protection
          </h3>
          <p className="mt-1.5 text-sm font-medium text-slate-800">
            {MASK_LABELS[safety.mask_tier]}
          </p>
          {safety.cloth_mask_ineffective && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Cloth and surgical masks do not filter fine PM2.5 particles.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-900">
            Indoor ventilation
          </h3>
          <p className="mt-1.5 text-sm text-slate-700">
            {safety.ventilation_guidance}
          </p>
        </div>
      </div>
    </section>
  );
}
