import { type PointerEvent, useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock3,
  HeartHandshake,
  LogIn,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  Sun,
  Wind,
} from 'lucide-react';
import type { AppView } from '../components/DesktopNav';
import { useAuth } from '../lib/auth';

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

const DAILY_BENEFITS: ReadonlyArray<{
  title: string;
  description: string;
  icon: typeof ShieldAlert;
}> = [
  {
    title: 'Before you step out',
    description:
      'Get clear Go, Caution, or Stay Indoors advice with a simple carry checklist for masks, layers, and water.',
    icon: ShieldAlert,
  },
  {
    title: 'Tailored to your household',
    description:
      'See separate care tips for kids, parents, asthma or allergy sensitivities, daily commuters, and pets.',
    icon: HeartHandshake,
  },
  {
    title: 'Cleanest hours of the day',
    description:
      'Spot the safest time windows for walks, outdoor runs, school trips, and airing out your rooms.',
    icon: Clock3,
  },
  {
    title: 'Ask in plain words',
    description:
      'Ask everyday questions like "Should I skip my run?" or "Is it safe to open windows tonight?"',
    icon: MessageCircle,
  },
];

const HOW_IT_WORKS: ReadonlyArray<{
  step: string;
  title: string;
  description: string;
}> = [
  {
    step: '01',
    title: 'Pick your area',
    description: 'Use live GPS or search any city or neighborhood in seconds.',
  },
  {
    step: '02',
    title: 'Optional household setup',
    description: 'Add who you are planning for, or skip straight into the app.',
  },
  {
    step: '03',
    title: 'Get your daily plan',
    description: 'Follow clear advice, cleaner time windows, and instant answers.',
  },
];

/**
 * Consumer-focused landing page for VayuSaathi featuring plain-language benefits,
 * a spacious CSS 3D snapshot preview, and a 3-step getting-started overview.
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
    const ry = Number((normX * 10).toFixed(2));
    const rx = Number((-normY * 9).toFixed(2));
    setTilt({ rx, ry });
  };

  const resetTilt = (): void => {
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-slate-950 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-teal-500/15 via-slate-950 to-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 text-xs font-bold text-slate-950 shadow-md shadow-teal-500/15 sm:h-9 sm:w-9 sm:text-sm"
            >
              VS
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold tracking-tight text-white sm:text-base">
                VayuSaathi
              </p>
              <p className="hidden truncate text-[11px] text-slate-400 sm:block">
                Daily air and weather guide
              </p>
            </div>
          </div>

          <nav
            aria-label="Landing top navigation"
            className="ml-auto flex shrink-0 items-center justify-end gap-1.5 sm:gap-2.5"
          >
            {hasActiveDashboard && (
              <button
                type="button"
                onClick={onTryLiveWithoutSetup}
                className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-xl border border-teal-400/35 bg-teal-400/15 px-2.5 py-1.5 text-xs font-semibold text-teal-200 transition hover:bg-teal-400/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:min-h-[38px] sm:px-3.5 sm:py-2 sm:text-sm"
              >
                Open dashboard
              </button>
            )}
            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.05] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:min-h-[38px] sm:px-3.5 sm:py-2 sm:text-sm"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>Sign in</span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-10 px-4 pt-6 pb-12 sm:space-y-12 sm:px-6 sm:pt-10 sm:pb-14 lg:space-y-16 lg:pt-14 lg:pb-16">
        {/* Hero section */}
        <section
          aria-labelledby="landing-hero-title"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10"
        >
          <div className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-6">
            <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-teal-400/25 bg-teal-400/10 px-3 py-1 text-xs font-medium text-teal-200">
              <Wind aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>Made for Indian cities and winters</span>
            </span>

            <div className="space-y-3 sm:space-y-3.5">
              <h1
                id="landing-hero-title"
                className="text-[1.75rem] leading-[1.16] font-bold tracking-tight text-white sm:text-4xl sm:leading-[1.14] lg:text-5xl lg:leading-[1.12]"
              >
                Know when the air outside is safe for your family.
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                Check when to step out, when to open your windows, what to carry
                outdoors, and how to look after kids, parents, and pets.
              </p>
            </div>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={onStartSetup}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-400 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-teal-500/20 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:w-auto"
              >
                <span>Start your setup</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>

              <button
                type="button"
                onClick={onTryLiveWithoutSetup}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-white/15 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:w-auto"
              >
                Try live without setup
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Guest Mode works right away on your device with no sign-up
              required.
            </p>
          </div>

          {/* Spacious interactive CSS 3D daily snapshot preview */}
          <div className="min-w-0 lg:col-span-6">
            <div
              data-testid="landing-3d-stage"
              onPointerMove={handleStagePointerMove}
              onPointerLeave={resetTilt}
              className="perspective-1000 relative mx-auto max-w-xl"
            >
              <div
                aria-hidden="true"
                className="animate-float-slow pointer-events-none absolute -top-4 right-0 h-36 w-36 rounded-full bg-teal-400/15 blur-3xl sm:-right-6 sm:-top-6 sm:h-44 sm:w-44"
              />
              <div
                aria-hidden="true"
                className="animate-float-reverse pointer-events-none absolute -bottom-4 left-0 h-32 w-32 rounded-full bg-emerald-400/10 blur-3xl sm:-bottom-6 sm:-left-6 sm:h-40 sm:w-40"
              />

              <div
                data-testid="landing-3d-card"
                style={{
                  transform: prefersReducedMotion
                    ? 'none'
                    : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                }}
                className="preserve-3d relative space-y-3 rounded-3xl border border-white/[0.12] bg-slate-900/85 p-4 shadow-2xl shadow-slate-950/80 backdrop-blur-xl transition-transform duration-200 ease-out sm:p-6"
              >
                {/* Top bar with clear verdict badge */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 sm:pb-3.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <Sun aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-teal-300" />
                    <span>Sample daily snapshot</span>
                  </span>
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-teal-400/35 bg-teal-400/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 sm:px-3 sm:text-xs">
                    Evening walk: 4:30 PM - 6:00 PM
                  </span>
                </div>

                {/* Live status & indoor window grid */}
                <div
                  style={{
                    transform: prefersReducedMotion
                      ? 'none'
                      : 'translateZ(18px)',
                  }}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                >
                  <div className="min-w-0 rounded-2xl border border-amber-400/30 bg-amber-500/[0.08] p-3.5 sm:p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/80">
                      Air outside
                    </p>
                    <p className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-white">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-400"
                      />
                      <span>Poor · Carry an N95 mask</span>
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      Busy roads have heavy haze through late morning.
                    </p>
                  </div>

                  <div className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 sm:p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Indoor window tip
                    </p>
                    <p className="mt-1.5 text-sm font-semibold text-white">
                      Air out rooms: 2:00 PM - 3:30 PM
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      Breeze picks up mid-afternoon. Keep windows shut overnight.
                    </p>
                  </div>
                </div>

                {/* Clean example question & answer below without overlap */}
                <div
                  style={{
                    transform: prefersReducedMotion
                      ? 'none'
                      : 'translateZ(28px)',
                  }}
                  className="min-w-0 rounded-2xl border border-teal-400/25 bg-slate-950/90 p-3.5 sm:p-4"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
                    <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>Ask in everyday words</span>
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-white">
                    “Can my dad go for his morning walk?”
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    Better to wait until 9 AM. Early haze is heavy near main
                    roads today.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How VayuSaathi helps every day */}
        <section
          aria-labelledby="daily-help-heading"
          className="space-y-4 sm:space-y-5"
        >
          <div className="max-w-2xl space-y-1.5">
            <h2
              id="daily-help-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              How VayuSaathi helps every day
            </h2>
            <p className="text-sm text-slate-400">
              Practical answers built around your routine, not raw sensor charts.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {DAILY_BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="surface-card min-w-0 rounded-2xl border border-white/[0.08] bg-slate-900/65 p-4 backdrop-blur-xl sm:p-5"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-400/15 text-teal-300">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h3 className="mt-3 text-sm font-semibold text-white sm:mt-3.5">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* How it works 3-step strip */}
        <section
          aria-labelledby="how-it-works-heading"
          className="space-y-4 sm:space-y-5"
        >
          <h2
            id="how-it-works-heading"
            className="text-xl font-bold tracking-tight text-white sm:text-2xl"
          >
            How it works
          </h2>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3 md:gap-4">
            {HOW_IT_WORKS.map((step) => (
              <div
                key={step.step}
                className="min-w-0 rounded-2xl border border-white/[0.08] bg-slate-900/55 p-4 sm:p-5"
              >
                <span className="tabular-nums text-xs font-bold tracking-wider text-teal-300">
                  Step {step.step}
                </span>
                <h3 className="mt-1.5 text-sm font-semibold text-white">
                  {step.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Compact closing CTA band */}
        <section
          aria-labelledby="closing-cta-heading"
          className="rounded-3xl border border-teal-400/20 bg-gradient-to-r from-teal-500/10 via-slate-900/80 to-emerald-500/10 p-5 sm:p-7 lg:p-8"
        >
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 space-y-1">
              <h2
                id="closing-cta-heading"
                className="text-xl font-bold tracking-tight text-white sm:text-2xl"
              >
                Check your air in seconds
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                Start with your area or open a live view without creating an
                account.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap md:shrink-0">
              <button
                type="button"
                onClick={onStartSetup}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:w-auto"
              >
                <span>Start your setup</span>
              </button>
              <button
                type="button"
                onClick={onTryLiveWithoutSetup}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 sm:w-auto"
              >
                Try live without setup
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] bg-slate-950/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-5">
          <p className="text-xs leading-relaxed text-slate-400">
            <strong className="font-semibold text-slate-200">
              Not medical advice:
            </strong>{' '}
            Environmental and general wellness guidance only. Consult a
            qualified doctor for active breathing or heart symptoms.
          </p>
          <nav
            aria-label="Landing footer links"
            className="flex shrink-0 flex-wrap items-center gap-4 text-xs text-slate-400"
          >
            <button
              type="button"
              onClick={() => onOpenView('privacy')}
              className="py-1 transition hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onOpenView('terms')}
              className="py-1 transition hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => onOpenView('contact')}
              className="py-1 transition hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Contact
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
