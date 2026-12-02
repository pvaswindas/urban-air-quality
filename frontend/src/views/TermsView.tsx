interface TermsViewProps {
  onGoToToday: () => void;
}

/**
 * Terms of Use and Health Disclaimer view for VayuSaathi.
 */
export function TermsView({ onGoToToday }: TermsViewProps): JSX.Element {
  return (
    <section
      aria-labelledby="terms-heading"
      className="surface-card space-y-5 rounded-3xl border border-line bg-card p-5 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent-text">
            Terms &amp; health disclaimer
          </p>
          <h1
            id="terms-heading"
            className="mt-1 font-display text-xl font-bold text-ink sm:text-2xl"
          >
            Terms of use and safety notice
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToToday}
          className="min-h-[40px] rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Back to Today
        </button>
      </div>

      <div className="space-y-4 text-sm leading-relaxed text-ink-muted">
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-ink">
          <h2 className="font-display text-base font-semibold text-accent-text">
            Not medical advice
          </h2>
          <p className="mt-1.5">
            VayuSaathi provides environmental air-quality and general safety
            guidance for informational purposes only. It is not a medical
            device and does not diagnose, treat, or replace advice from a
            qualified physician. Always consult a doctor for active breathing
            symptoms, asthma or COPD flare-ups, pregnancy, young children, or
            heart conditions. In a medical emergency in India, call 112, 108, or
            the AIIMS National Poisons Information Centre at 1800-116-117.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-elevated/60 p-4">
          <h2 className="font-display text-base font-semibold text-ink">
            Sensor and AI limitations
          </h2>
          <p className="mt-1.5">
            Air-quality readings combine ground monitors (OpenAQ v3) and
            modelled atmospheric forecasts (Open-Meteo), and summaries may use
            Google Gemini. Monitors can experience outages or local street-level
            differences, so always prioritize visible smoke, symptoms, and
            official advisories.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-elevated/60 p-4">
          <h2 className="font-display text-base font-semibold text-ink">
            Acceptable use and availability
          </h2>
          <p className="mt-1.5">
            VayuSaathi is offered as-is for personal and household planning.
            Automated scraping, abusive request rates, or attempts to access
            another person&apos;s account are prohibited, and rate limits apply
            to keep the service reliable for everyone.
          </p>
        </div>
      </div>
    </section>
  );
}
