import { type PointerEvent, useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock3,
  HeartHandshake,
  LogIn,
  MapPin,
  ShieldCheck,
  Sparkles,
  Wind,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import type { AppView } from '../types/profile';

interface LandingViewProps {
  hasActiveDashboard: boolean;
  onStartSetup: () => void;
  onTryLiveWithoutSetup: () => void;
  onOpenView: (view: AppView) => void;
}

interface TiltState {
  rx: number;
  ry: number;
}

const CPCB_SPECTRUM_SEGMENTS: ReadonlyArray<{
  label: string;
  widthPct: number;
  color: string;
}> = [
  { label: 'Good (0-50)', widthPct: 10, color: '#10b981' },
  { label: 'Satisfactory (51-100)', widthPct: 10, color: '#84cc16' },
  { label: 'Moderate (101-200)', widthPct: 20, color: '#f59e0b' },
  { label: 'Poor (201-300)', widthPct: 20, color: '#f97316' },
  { label: 'Very Poor (301-400)', widthPct: 20, color: '#f43f5e' },
  { label: 'Severe (401-500)', widthPct: 20, color: '#dc2626' },
];

const HOUSEHOLD_BENTO: ReadonlyArray<{
  title: string;
  description: string;
  icon: typeof Clock3;
}> = [
  {
    title: 'Waking-hour windows',
    description:
      'Checks air strictly during your 5 AM – 9 PM waking day so outdoor and ventilation windows stay practical.',
    icon: Clock3,
  },
  {
    title: 'Tailored to your home',
    description:
      'Adapts precautions for asthma, allergies, young kids, seniors, HEPA air purifiers, and pets.',
    icon: HeartHandshake,
  },
  {
    title: 'Practical fallbacks',
    description:
      'Adds clear "if you still go" safety steps for school runs and commutes you cannot reschedule.',
    icon: ShieldCheck,
  },
  {
    title: 'CPCB NAQI & live map',
    description:
      'Translates official 6-band Indian CPCB readings and lets you explore nearby ground sensors on a live map.',
    icon: MapPin,
  },
];

const HOW_IT_WORKS: ReadonlyArray<{
  step: string;
  title: string;
  description: string;
}> = [
  {
    step: '01',
    title: 'Choose your location',
    description:
      'Use live GPS or search any Indian city or neighborhood in seconds.',
  },
  {
    step: '02',
    title: 'Tune to your household',
    description:
      'Select sensitivities, air purifiers, N95 masks, and habits in ~30 seconds.',
  },
  {
    step: '03',
    title: 'Act with confidence',
    description:
      'Follow your cleanest outdoor slot, carry checklist, and AI day-plan advice.',
  },
];

const SAMPLE_CARRY_PILLS = ['N95 Mask', 'Shut Windows', 'Purifier High'];

/**
 * VayuSaathi v2 Landing Page built strictly with semantic 3-theme tokens,
 * responsive single-row 390px mobile header, TodayView-aligned briefing preview card,
 * and 4-card Indian household bento.
 */
export function LandingView({
  hasActiveDashboard,
  onStartSetup,
  onTryLiveWithoutSetup,
  onOpenView,
}: LandingViewProps): JSX.Element {
  const { isAuthEnabled, isAuthenticated, signInWithGoogle } = useAuth();
  const [tilt, setTilt] = useState<TiltState>({ rx: 0, ry: 0 });
  const [prefersReducedMotion, setPrefersReducedMotion] =
    useState<boolean>(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mediaQuery.matches);
    const onChange = (event: MediaQueryListEvent): void => {
      setPrefersReducedMotion(event.matches);
      if (event.matches) {
        setTilt({ rx: 0, ry: 0 });
      }
    };
    mediaQuery.addEventListener('change', onChange);
    return () => {
      mediaQuery.removeEventListener('change', onChange);
    };
  }, []);

  const handleStagePointerMove = (
    event: PointerEvent<HTMLDivElement>,
  ): void => {
    if (prefersReducedMotion || event.pointerType === 'touch') {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const normX = (event.clientX - rect.left) / rect.width - 0.5;
    const normY = (event.clientY - rect.top) / rect.height - 0.5;
    const ry = Number((normX * 8).toFixed(2));
    const rx = Number((-normY * 7).toFixed(2));
    setTilt({ rx, ry });
  };

  const resetTilt = (): void => {
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-surface text-ink">
      {/* Sticky Minimal Navbar */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent font-display text-xs font-extrabold text-accent-ink shadow-sm sm:h-9 sm:w-9 sm:text-sm"
            >
              VS
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-[15px] font-bold tracking-tight text-ink sm:text-base">
                VayuSaathi
              </p>
              <p className="hidden truncate text-[11px] text-ink-muted sm:block">
                Daily air &amp; winter guide
              </p>
            </div>
          </div>

          <nav
            aria-label="Landing top navigation"
            className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2.5"
          >
            <button
              type="button"
              onClick={onTryLiveWithoutSetup}
              className="inline-flex min-h-[34px] items-center justify-center whitespace-nowrap rounded-full border border-accent/35 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent-text transition hover:bg-accent/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:min-h-[38px] sm:px-4 sm:text-sm"
            >
              <span className="sm:hidden">Dashboard</span>
              <span className="hidden sm:inline">
                {hasActiveDashboard ? 'Open dashboard' : 'Open dashboard'}
              </span>
            </button>

            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  if (isAuthEnabled) {
                    void signInWithGoogle();
                  } else {
                    onOpenView('profile');
                  }
                }}
                className="inline-flex min-h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-ink-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:min-h-[38px] sm:px-4 sm:text-sm"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>Sign in</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-12 px-4 pt-7 pb-12 sm:space-y-16 sm:px-6 sm:pt-12 sm:pb-16">
        {/* Hero Section (6/6 Desktop Split) */}
        <section
          aria-labelledby="landing-hero-title"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10"
        >
          <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-6">
            <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-accent/35 bg-accent/15 px-3.5 py-1 text-xs font-semibold text-accent-text">
              <Wind aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>Made for Indian cities &amp; winters</span>
            </span>

            <div className="space-y-3 sm:space-y-4">
              <h1
                id="landing-hero-title"
                className="font-display text-[1.85rem] font-extrabold leading-[1.14] tracking-tight text-ink sm:text-4xl sm:leading-[1.12] lg:text-5xl lg:leading-[1.1]"
              >
                Know when the air outside is safe for your family.
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-ink-muted sm:text-base">
                Check when to step out, when to open your windows, what to carry
                outdoors, and how to look after kids, parents, and pets.
              </p>
            </div>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={onStartSetup}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-accent px-6 py-3 text-sm font-semibold text-accent-ink shadow-lg transition hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:w-auto"
              >
                <span>Start your setup</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onTryLiveWithoutSetup}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-line bg-card px-5 py-3 text-sm font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:w-auto"
              >
                Try live without setup
              </button>
            </div>

            <p className="text-xs leading-relaxed text-ink-muted">
              Guest Mode works immediately on your device with no sign-up
              required.
            </p>
          </div>

          {/* Floating Sample Daily Briefing Preview Card */}
          <div className="min-w-0 lg:col-span-6">
            <div
              data-testid="landing-3d-stage"
              onPointerMove={handleStagePointerMove}
              onPointerLeave={resetTilt}
              className="perspective-1000 relative mx-auto max-w-xl"
            >
              <div
                aria-hidden="true"
                className="animate-float-slow pointer-events-none absolute -top-4 right-0 h-36 w-36 rounded-full bg-accent/15 blur-3xl sm:-right-6 sm:-top-6 sm:h-44 sm:w-44"
              />

              <article
                data-testid="landing-3d-card"
                aria-label="Sample daily briefing preview"
                style={{
                  transform: prefersReducedMotion
                    ? 'none'
                    : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                }}
                className="preserve-3d relative space-y-4 rounded-3xl border border-line bg-card p-5 shadow-2xl transition-transform duration-200 ease-out sm:p-6"
              >
                {/* Household Context Pill */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/15 px-3 py-1 text-[11px] font-semibold text-accent-text">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>For your home · Parents (Asthma) · Purifier</span>
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    SAMPLE BRIEFING
                  </span>
                </div>

                {/* CPCB NAQI Score + Official Band + Scale */}
                <div
                  style={{
                    transform: prefersReducedMotion
                      ? 'none'
                      : 'translateZ(14px)',
                  }}
                  className="space-y-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2.5">
                      <span className="tabular-nums font-display text-5xl font-extrabold tracking-tight text-ink">
                        395
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        CPCB NAQI
                      </span>
                    </div>
                    <span className="status-badge-verypoor rounded-full border px-3 py-1 text-xs font-bold">
                      Very Poor
                    </span>
                  </div>

                  {/* Horizontal CPCB Spectrum Bar */}
                  <div className="space-y-1">
                    <div className="relative h-2.5 w-full rounded-full bg-elevated">
                      <div className="flex h-full w-full overflow-hidden rounded-full">
                        {CPCB_SPECTRUM_SEGMENTS.map((seg) => (
                          <span
                            key={seg.label}
                            style={{
                              width: `${seg.widthPct}%`,
                              backgroundColor: seg.color,
                            }}
                            className="h-full opacity-85"
                          />
                        ))}
                      </div>
                      <span
                        aria-hidden="true"
                        style={{ left: '79%' }}
                        className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-ink shadow"
                      />
                    </div>
                    <div className="flex justify-between text-[10px] tabular-nums text-ink-muted">
                      <span>0</span>
                      <span>200</span>
                      <span>300</span>
                      <span>400</span>
                      <span>500+</span>
                    </div>
                  </div>

                  <p className="text-sm font-semibold leading-snug text-ink">
                    Skip the morning walk. Best air is 3:00 – 4:30 PM.
                  </p>
                </div>

                {/* 3 Carry Pills */}
                <div
                  style={{
                    transform: prefersReducedMotion
                      ? 'none'
                      : 'translateZ(18px)',
                  }}
                  className="flex flex-wrap gap-2"
                >
                  {SAMPLE_CARRY_PILLS.map((pill) => (
                    <span
                      key={pill}
                      className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/15 px-3 py-1 text-xs font-semibold text-accent-text"
                    >
                      <Check className="h-3 w-3 shrink-0" />
                      <span>{pill}</span>
                    </span>
                  ))}
                </div>

                {/* Indoor Ventilation Tip */}
                <div className="rounded-2xl border border-line bg-elevated/70 p-3.5 text-xs leading-relaxed text-ink-muted">
                  <strong className="font-semibold text-ink">
                    Indoor ventilation:
                  </strong>{' '}
                  Open windows 20 mins max around 3:00 PM when afternoon wind
                  clears trapped smog.
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* 4-Card Bento: Built for real Indian households */}
        <section
          aria-labelledby="daily-help-heading"
          className="space-y-4 sm:space-y-5"
        >
          <div className="max-w-2xl space-y-1.5">
            <h2
              id="daily-help-heading"
              className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl"
            >
              Built for real Indian households
            </h2>
            <p className="text-sm text-ink-muted">
              Practical answers built around your routine, not raw pollutant
              spreadsheets.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HOUSEHOLD_BENTO.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="surface-card min-w-0 rounded-2xl border border-line bg-card p-5"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/35 bg-accent/15 text-accent-text">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h3 className="mt-3.5 font-display text-sm font-bold text-ink">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* 3-Step How It Works Strip */}
        <section
          aria-labelledby="how-it-works-heading"
          className="space-y-4 sm:space-y-5"
        >
          <h2
            id="how-it-works-heading"
            className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl"
          >
            How it works
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {HOW_IT_WORKS.map((step) => (
              <div
                key={step.step}
                className="min-w-0 rounded-2xl border border-line bg-card p-5"
              >
                <span className="tabular-nums text-xs font-bold tracking-wider text-accent-text">
                  Step {step.step}
                </span>
                <h3 className="mt-1.5 font-display text-sm font-bold text-ink">
                  {step.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Closing CTA Band */}
        <section
          aria-labelledby="closing-cta-heading"
          className="rounded-3xl border border-accent/30 bg-card p-6 sm:p-8"
        >
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 space-y-1">
              <h2
                id="closing-cta-heading"
                className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl"
              >
                Check your air in seconds
              </h2>
              <p className="text-sm leading-relaxed text-ink-muted">
                Start with your household preferences or open a live view in
                Guest Mode right away.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap md:shrink-0">
              <button
                type="button"
                onClick={onStartSetup}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:w-auto"
              >
                <span>Start your setup</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onTryLiveWithoutSetup}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-line bg-elevated px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent sm:w-auto"
              >
                Try live without setup
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-line bg-surface/90">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-ink">
              VayuSaathi · Personal environmental health assistant
            </p>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Not medical advice. Environmental guidance only; consult a doctor
              for active symptoms.
            </p>
          </div>
          <nav
            aria-label="Landing footer links"
            className="flex shrink-0 flex-wrap items-center gap-4 text-xs text-ink-muted"
          >
            <button
              type="button"
              onClick={() => onOpenView('privacy')}
              className="py-1 font-medium transition hover:text-accent-text"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onOpenView('terms')}
              className="py-1 font-medium transition hover:text-accent-text"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => onOpenView('contact')}
              className="py-1 font-medium transition hover:text-accent-text"
            >
              Contact
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
