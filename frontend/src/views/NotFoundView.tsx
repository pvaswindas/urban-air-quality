interface NotFoundViewProps {
  onGoToToday: () => void;
}

/**
 * Clean 404 fallback view rendered when an unknown route or hash is visited.
 */
export function NotFoundView({ onGoToToday }: NotFoundViewProps): JSX.Element {
  return (
    <section
      aria-labelledby="not-found-heading"
      className="surface-card mx-auto max-w-xl rounded-3xl border border-white/[0.08] bg-slate-900/70 p-6 text-center backdrop-blur-xl sm:p-8"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
        404
      </p>
      <h1
        id="not-found-heading"
        className="mt-2 text-2xl font-bold text-white"
      >
        Page not found
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">
        We could not find the view you requested. Return to Today to check live
        air quality and your daily routine.
      </p>
      <div className="mt-6 flex justify-center">
        <button
          type="button"
          onClick={onGoToToday}
          className="min-h-[44px] rounded-xl bg-teal-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
        >
          Go to Today
        </button>
      </div>
    </section>
  );
}
