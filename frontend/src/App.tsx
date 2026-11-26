import { useCallback, useEffect, useRef, useState } from 'react';
import { AtmosphereCanvas } from './components/AtmosphereCanvas';
import { ExposureMemoryCard } from './components/ExposureMemoryCard';
import { ForecastStrip } from './components/ForecastStrip';
import { OnboardingModal } from './components/OnboardingModal';
import { ProfileDrawer } from './components/ProfileDrawer';
import { RoutinePanel } from './components/RoutinePanel';
import { ColdCoBanner, VerdictCard } from './components/SafetyCards';
import { TopBar } from './components/TopBar';
import {
  fetchMemory,
  generatePlan,
  syncProfileToMemory,
} from './lib/api';
import { useAuth } from './lib/auth';
import {
  getDefaultProfile,
  loadSavedProfile,
  resetProfile,
  saveProfile,
  toSyncedProfile,
} from './lib/profile';
import type {
  LanguageType,
  MemoryResponse,
  PlanRequest,
  PlanResponse,
} from './types/conditions';
import type { LocationTarget, UserProfile } from './types/profile';

function getAmbientGlowClass(naqiIndex: number | undefined): string {
  if (naqiIndex === undefined || naqiIndex <= 100) {
    return 'from-teal-500/15 via-slate-950 to-slate-950';
  }
  if (naqiIndex <= 200) {
    return 'from-amber-500/15 via-slate-950 to-slate-950';
  }
  return 'from-rose-600/20 via-slate-950 to-slate-950';
}

function getNaqiBadgeClass(category: string): string {
  switch (category) {
    case 'Good':
      return 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200';
    case 'Satisfactory':
      return 'border-lime-400/40 bg-lime-500/20 text-lime-200';
    case 'Moderately Polluted':
      return 'border-amber-400/40 bg-amber-500/20 text-amber-200';
    case 'Poor':
      return 'border-orange-400/40 bg-orange-500/20 text-orange-200';
    case 'Very Poor':
      return 'border-rose-400/40 bg-rose-500/20 text-rose-200';
    default:
      return 'border-red-500/60 bg-red-600/25 text-red-100';
  }
}

/**
 * Root VayuSaathi atmospheric dashboard powered by a single-call
 * `POST /api/v1/plan` flow and persistent localStorage user preferences.
 */
export function App(): JSX.Element {
  const { activeUserId, authReady } = useAuth();
  const userId = activeUserId;
  const initialSaved = loadSavedProfile();
  const [profile, setProfile] = useState<UserProfile>(
    () => initialSaved ?? getDefaultProfile(),
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => initialSaved === null,
  );
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);

  const [activeTarget, setActiveTarget] = useState<LocationTarget>(() => ({
    kind: 'city',
    city: (initialSaved ?? getDefaultProfile()).homeCity,
  }));

  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [memory, setMemory] = useState<MemoryResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchPlanFor = useCallback(
    async (target: LocationTarget, activeProfile: UserProfile): Promise<void> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsLoading(true);
      setErrorMessage('');

      const payload: PlanRequest = {
        ...(target.kind === 'city'
          ? { city: target.city }
          : { lat: target.lat, lon: target.lon }),
        persona: activeProfile.persona,
        activities: activeProfile.activities,
        indoor_heating: activeProfile.indoorHeating,
        has_air_purifier: activeProfile.hasAirPurifier,
        language: activeProfile.language,
        user_id: userId,
      };

      try {
        const result = await generatePlan(payload, controller.signal);
        if (!controller.signal.aborted) {
          setPlan(result);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!controller.signal.aborted) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Unable to load air quality and safety routine. Try again.',
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    [userId],
  );

  useEffect(() => {
    if (!authReady) {
      return;
    }
    const controller = new AbortController();
    void fetchMemory(userId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setMemory(res);
        }
      })
      .catch(() => {
        // Memory card degrades gracefully if offline or aborted.
      });
    return () => {
      controller.abort();
    };
  }, [authReady, userId]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    void fetchPlanFor(activeTarget, profile);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [authReady, activeTarget, profile, fetchPlanFor]);

  const handleSelectCity = (city: string): void => {
    setActiveTarget({ kind: 'city', city });
  };

  const handleUseGeolocation = (): void => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setActiveTarget({
          kind: 'coords',
          lat: Number(position.coords.latitude.toFixed(4)),
          lon: Number(position.coords.longitude.toFixed(4)),
          label: 'Near me',
        });
      },
      () => {
        setErrorMessage(
          'Location permission was denied. Search a city or pick a saved pill.',
        );
      },
      { timeout: 8000 },
    );
  };

  const handleLanguageChange = (language: LanguageType): void => {
    const updated = { ...profile, language };
    setProfile(updated);
    saveProfile(updated);
  };

  const handleSaveProfile = (updated: UserProfile): void => {
    setProfile(updated);
    saveProfile(updated);
    setIsDrawerOpen(false);
    setActiveTarget({ kind: 'city', city: updated.homeCity });
    void syncProfileToMemory(userId, toSyncedProfile(updated))
      .then((res) => setMemory(res))
      .catch(() => {
        // Keep localStorage as instant cache if background sync fails.
      });
  };

  const handleCompleteOnboarding = (updated: UserProfile): void => {
    setProfile(updated);
    saveProfile(updated);
    setShowOnboarding(false);
    setActiveTarget({ kind: 'city', city: updated.homeCity });
    void syncProfileToMemory(userId, toSyncedProfile(updated))
      .then((res) => setMemory(res))
      .catch(() => {
        // Keep localStorage as instant cache if background sync fails.
      });
  };

  const handleCheckInSuccess = (updatedMemory: MemoryResponse): void => {
    setMemory(updatedMemory);
    void fetchPlanFor(activeTarget, profile);
  };

  const handleSkipOnboarding = (): void => {
    saveProfile(profile);
    setShowOnboarding(false);
  };

  const handleResetProfile = (): void => {
    const defaults = resetProfile();
    setProfile(defaults);
    setIsDrawerOpen(false);
    setActiveTarget({ kind: 'city', city: defaults.homeCity });
  };

  const conditions = plan?.conditions ?? null;

  return (
    <div
      className={`min-h-screen flex flex-col bg-slate-950 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] ${getAmbientGlowClass(conditions?.naqi.index)} text-slate-100`}
    >
      <TopBar
        profile={profile}
        activeTarget={activeTarget}
        isLoading={isLoading}
        onSelectCity={handleSelectCity}
        onUseGeolocation={handleUseGeolocation}
        onChangeLanguage={handleLanguageChange}
        onOpenProfile={() => setIsDrawerOpen(true)}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div aria-live="polite" className="space-y-6">
          {errorMessage !== '' && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-950/60 p-4 text-sm text-rose-100"
            >
              {errorMessage}
            </div>
          )}

          {isLoading && plan === null && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="skeleton-shimmer h-64 rounded-2xl border border-white/10 lg:col-span-5" />
              <div className="skeleton-shimmer h-64 rounded-2xl border border-white/10 lg:col-span-7" />
              <div className="skeleton-shimmer h-56 rounded-2xl border border-white/10 lg:col-span-12" />
            </div>
          )}

          {conditions !== null && plan !== null && (
            <>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section
                  aria-labelledby="hero-naqi-heading"
                  className="bento-tilt relative min-h-[260px] overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 p-5 backdrop-blur-md lg:col-span-5"
                >
                  <AtmosphereCanvas
                    naqiIndex={conditions.naqi.index}
                    windKph={conditions.weather.wind_kph}
                    coldAlert={conditions.safety.cold_alert}
                  />

                  <div className="relative z-10 flex h-full flex-col justify-between">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2
                          id="hero-naqi-heading"
                          className="text-lg font-bold text-white sm:text-xl"
                        >
                          {conditions.location.name}
                          {conditions.location.admin1 !== null
                            ? `, ${conditions.location.admin1}`
                            : ''}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-300">
                          Dominant:{' '}
                          <span className="font-mono uppercase text-white">
                            {conditions.naqi.dominant_pollutant}
                          </span>
                        </p>
                      </div>

                      <span
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          conditions.is_fallback
                            ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                            : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                        }`}
                      >
                        {conditions.is_fallback
                          ? 'Modelled Fallback'
                          : 'Live Station'}
                      </span>
                    </div>

                    <div className="my-4">
                      <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
                        CPCB NAQI
                      </p>
                      <div className="mt-1 flex flex-wrap items-baseline gap-3">
                        <span className="text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
                          {conditions.naqi.index}
                        </span>
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-bold ${getNaqiBadgeClass(conditions.naqi.category)}`}
                        >
                          {conditions.naqi.category}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs">
                      <span className="font-semibold text-teal-300">
                        {conditions.naqi.who_pm25_multiple !== null
                          ? `${conditions.naqi.who_pm25_multiple}× WHO 2021`
                          : 'WHO ratio N/A'}
                      </span>
                      <span className="text-slate-300">
                        PM2.5:{' '}
                        {conditions.pollutants.pm2_5 !== null
                          ? `${conditions.pollutants.pm2_5} µg/m³`
                          : 'N/A'}
                      </span>
                    </div>
                  </div>
                </section>

                <div className="lg:col-span-7">
                  <VerdictCard
                    naqi={conditions.naqi}
                    safety={conditions.safety}
                    weather={conditions.weather}
                  />
                </div>
              </div>

              <ColdCoBanner
                safety={conditions.safety}
                weather={conditions.weather}
              />

              <ForecastStrip hourlyWindow={conditions.hourly_window} />

              <ExposureMemoryCard
                userId={userId}
                conditions={conditions}
                memory={memory}
                onCheckInSuccess={handleCheckInSuccess}
              />

              <RoutinePanel
                plan={plan}
                displayName={profile.displayName}
              />
            </>
          )}
        </div>
      </main>

      <footer className="border-t border-white/10 bg-slate-950/80">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <p className="text-xs leading-relaxed text-slate-400">
            <strong className="font-semibold text-slate-200">
              Not medical advice:
            </strong>{' '}
            VayuSaathi provides environmental and general wellness guidance
            only. Consult a qualified doctor for active breathing symptoms,
            pregnancy, young children, or chronic lung or heart conditions.
          </p>
        </div>
      </footer>

      {showOnboarding && (
        <OnboardingModal
          initialProfile={profile}
          onComplete={handleCompleteOnboarding}
          onSkip={handleSkipOnboarding}
        />
      )}

      <ProfileDrawer
        key={`${profile.homeCity}-${profile.persona}-${profile.language}-${isDrawerOpen ? 'open' : 'closed'}`}
        isOpen={isDrawerOpen}
        profile={profile}
        onClose={() => setIsDrawerOpen(false)}
        onSave={handleSaveProfile}
        onReset={handleResetProfile}
      />
    </div>
  );
}
