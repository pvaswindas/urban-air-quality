interface PrivacyViewProps {
  onGoToToday: () => void;
}

/**
 * Consumer-friendly Privacy Policy view explaining data storage and third-party APIs.
 */
export function PrivacyView({ onGoToToday }: PrivacyViewProps): JSX.Element {
  return (
    <section
      aria-labelledby="privacy-heading"
      className="surface-card space-y-5 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
            Privacy policy
          </p>
          <h1
            id="privacy-heading"
            className="mt-1 text-xl font-bold text-white sm:text-2xl"
          >
            How VayuSaathi handles your data
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToToday}
          className="min-h-[40px] rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
        >
          Back to Today
        </button>
      </div>

      <div className="space-y-4 text-sm leading-relaxed text-slate-300">
        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
          <h2 className="text-base font-semibold text-white">
            Location and saved places
          </h2>
          <p className="mt-1.5">
            If you choose live GPS, your browser shares coordinates only when
            you request a check. City searches and any places you save (labels,
            coordinates, and optional typical hours) are used solely to fetch
            local air quality, forecasts, and travel alerts.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
          <h2 className="text-base font-semibold text-white">
            Household profile, sensitivities, and check-ins
          </h2>
          <p className="mt-1.5">
            Household member names, age groups, health sensitivities, daily
            routines, home gear, and 7-day exposure or symptom check-ins are
            used only to personalize your daily safety plan, quick verdicts, and
            assistant replies.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
          <h2 className="text-base font-semibold text-white">
            Guest mode vs. Google sign-in and persistence
          </h2>
          <p className="mt-1.5">
            In Guest mode, a random device identifier is stored in your
            browser&apos;s local storage so your setup and 7-day check-ins stay
            available on this device. If you sign in with Google via Firebase
            Authentication, your guest setup and check-ins are migrated to your
            account in Google Cloud Firestore and the temporary guest record is
            removed.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
          <h2 className="text-base font-semibold text-white">
            Environmental data and AI processing
          </h2>
          <p className="mt-1.5">
            Coordinates and city queries are sent to OpenAQ v3 (ground sensor
            measurements), Open-Meteo (weather, forecasts, and modelled air
            quality), and OpenStreetMap Nominatim (reverse geocoding). When you
            generate a plan or ask the assistant, relevant environmental readings
            and household context are sent to Google Gemini to format guidance;
            your email address and authentication tokens are never shared with
            Gemini or weather providers.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
          <h2 className="text-base font-semibold text-white">
            Your choices
          </h2>
          <p className="mt-1.5">
            You can edit or remove household members and saved places anytime,
            reset your local device profile from Profile &amp; preferences, or
            reach out via the Contact page for account-related questions.
          </p>
        </div>
      </div>
    </section>
  );
}
