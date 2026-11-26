import { useCallback, useEffect, useRef, useState } from 'react';
import { AtmosphereCanvas } from './components/AtmosphereCanvas';
import { ExposureMemoryCard } from './components/ExposureMemoryCard';
import { ForecastStrip } from './components/ForecastStrip';
import { MobileNav, type MobileTabKey } from './components/MobileNav';
import { OnboardingModal } from './components/OnboardingModal';
import { PlaceTimelineCard } from './components/PlaceTimelineCard';
import { PlacesModal } from './components/PlacesModal';
import { ProfileDrawer } from './components/ProfileDrawer';
import { QuickVerdictCard } from './components/QuickVerdictCard';
import { RoutinePanel } from './components/RoutinePanel';
import {
  ColdCoBanner,
  HouseholdShield,
  VerdictCard,
} from './components/SafetyCards';
import { SetupModal } from './components/SetupModal';
import { TopBar } from './components/TopBar';
import {
  fetchAccountMe,
  fetchMemory,
  fetchPlaceTimeline,
  fetchSavedPlaces,
  generatePlan,
  reverseGeocode,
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
  AccountResponse,
  ConditionsResponse,
  LanguageType,
  MemoryResponse,
  PlanRequest,
  PlanResponse,
  SavedPlace,
  TimelineResponse,
  UserSetup,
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

function getSensorProvenanceLabel(conditions: ConditionsResponse): string {
  if (!conditions.is_fallback) {
    const dist = conditions.location.sensor_distance_km;
    return dist !== null
      ? `Live local sensor · ${dist} km away`
      : 'Live local sensor';
  }
  return 'Regional forecast';
}

function getTargetHeading(
  target: LocationTarget,
  conditions: ConditionsResponse,
): string {
  if (target.kind === 'saved_place') {
    return `${target.place.label} · ${target.place.area_name ?? target.place.city}`;
  }
  if (target.kind === 'live') {
    return target.areaName !== null
      ? `${target.areaName}, ${target.city}`
      : target.city;
  }
  return conditions.location.admin1 !== null
    ? `${conditions.location.name}, ${conditions.location.admin1}`
    : conditions.location.name;
}

/**
 * Root VayuSaathi atmospheric dashboard with 3-mode precision location engine,
 * Firebase Auth / Guest Mode, and shimmer loading states.
 */
export function App(): JSX.Element {
  const { activeUserId, authReady, isAuthenticated, getAuthHeaders } =
    useAuth();
  const userId = activeUserId;
  const initialSaved = loadSavedProfile();
  const [profile, setProfile] = useState<UserProfile>(
    () => initialSaved ?? getDefaultProfile(),
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => initialSaved === null,
  );
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [isPlacesOpen, setIsPlacesOpen] = useState<boolean>(false);
  const [isSetupOpen, setIsSetupOpen] = useState<boolean>(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [accountSetup, setAccountSetup] = useState<UserSetup | null>(null);
  const [timeline, setTimeline] = useState<TimelineResponse | null>(null);
  const [isTimelineLoading, setIsTimelineLoading] = useState<boolean>(false);

  const activeMobileTab: MobileTabKey = isPlacesOpen
    ? 'places'
    : isSetupOpen
      ? 'household'
      : isDrawerOpen
        ? 'profile'
        : 'today';

  const [activeTarget, setActiveTarget] = useState<LocationTarget>(() => ({
    kind: 'explore',
    city: (initialSaved ?? getDefaultProfile()).homeCity,
    label: (initialSaved ?? getDefaultProfile()).homeCity,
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
        ...(target.kind === 'live'
          ? { lat: target.lat, lon: target.lon }
          : target.kind === 'saved_place'
            ? { lat: target.place.lat, lon: target.place.lon }
            : target.lat !== undefined && target.lon !== undefined
              ? { lat: target.lat, lon: target.lon }
              : { city: target.city }),
        persona: activeProfile.persona,
        activities: activeProfile.activities,
        indoor_heating: activeProfile.indoorHeating,
        has_air_purifier: activeProfile.hasAirPurifier,
        language: activeProfile.language,
        user_id: userId,
      };

      try {
        const headers = await getAuthHeaders();
        const result = await generatePlan(payload, controller.signal, headers);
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
    [userId, getAuthHeaders],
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

    void getAuthHeaders()
      .then(async (headers) => {
        const [places, me] = await Promise.all([
          fetchSavedPlaces(headers, controller.signal),
          fetchAccountMe(headers, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          setSavedPlaces(places);
          setAccountSetup(me.setup);
        }
      })
      .catch(() => {
        // Saved places and setup degrade gracefully if unavailable.
      });

    return () => {
      controller.abort();
    };
  }, [authReady, userId, getAuthHeaders]);

  useEffect(() => {
    if (!authReady) {
      return;
    }
    void fetchPlanFor(activeTarget, profile);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [authReady, activeTarget, profile, fetchPlanFor]);

  useEffect(() => {
    if (!authReady || savedPlaces.length === 0) {
      setTimeline(null);
      return;
    }
    const controller = new AbortController();
    setIsTimelineLoading(true);
    const liveOptions =
      activeTarget.kind === 'live'
        ? {
            currentLat: activeTarget.lat,
            currentLon: activeTarget.lon,
            currentNaqi: plan?.conditions.naqi.index,
          }
        : {};
    void getAuthHeaders()
      .then((headers) =>
        fetchPlaceTimeline(headers, liveOptions, controller.signal),
      )
      .then((res) => {
        if (!controller.signal.aborted) {
          setTimeline(res);
        }
      })
      .catch(() => {
        // Timeline degrades gracefully if unavailable.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsTimelineLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    authReady,
    savedPlaces,
    activeTarget,
    plan?.conditions.naqi.index,
    getAuthHeaders,
  ]);

  const handleExploreCity = (city: string): void => {
    setActiveTarget({ kind: 'explore', city, label: city });
  };

  const handleSelectSavedPlace = (place: SavedPlace): void => {
    setActiveTarget({ kind: 'saved_place', place });
  };

  const handleUseGeolocation = (): void => {
    setIsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(5));
        const lon = Number(position.coords.longitude.toFixed(5));
        void reverseGeocode(lat, lon)
          .then((rev) => {
            setActiveTarget({
              kind: 'live',
              lat,
              lon,
              areaName: rev.area_name,
              city: rev.city,
              label: rev.area_name ?? rev.city,
            });
          })
          .catch(() => {
            setActiveTarget({
              kind: 'live',
              lat,
              lon,
              areaName: null,
              city: 'Current Location',
              label: 'Current Location',
            });
          });
      },
      () => {
        setIsLoading(false);
        setErrorMessage(
          'Location permission was denied. Search a city or pick a saved place.',
        );
      },
      { timeout: 8000 },
    );
  };

  const handleReturnFromExplore = (): void => {
    if (savedPlaces.length > 0) {
      setActiveTarget({ kind: 'saved_place', place: savedPlaces[0] });
    } else if ('geolocation' in navigator) {
      handleUseGeolocation();
    } else {
      setActiveTarget({
        kind: 'explore',
        city: profile.homeCity,
        label: profile.homeCity,
      });
    }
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
    setActiveTarget({
      kind: 'explore',
      city: updated.homeCity,
      label: updated.homeCity,
    });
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
    setActiveTarget({
      kind: 'explore',
      city: updated.homeCity,
      label: updated.homeCity,
    });
    void syncProfileToMemory(userId, toSyncedProfile(updated))
      .then((res) => setMemory(res))
      .catch(() => {
        // Keep localStorage as instant cache if background sync fails.
      });
  };

  const handleSkipOnboarding = (): void => {
    saveProfile(profile);
    setShowOnboarding(false);
  };

  const handleResetProfile = (): void => {
    const defaults = resetProfile();
    setProfile(defaults);
    setIsDrawerOpen(false);
    setActiveTarget({
      kind: 'explore',
      city: defaults.homeCity,
      label: defaults.homeCity,
    });
  };

  const handleCheckInSuccess = (updatedMemory: MemoryResponse): void => {
    setMemory(updatedMemory);
    void fetchPlanFor(activeTarget, profile);
  };

  const handleSetupSaved = (updatedAccount: AccountResponse): void => {
    setAccountSetup(updatedAccount.setup);
    void fetchPlanFor(activeTarget, profile);
  };

  const conditions = plan?.conditions ?? null;
  const homePlace = savedPlaces[0] ?? null;

  return (
    <div
      className={`min-h-screen flex flex-col bg-slate-950 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] ${getAmbientGlowClass(conditions?.naqi.index)} text-slate-100`}
    >
      <TopBar
        profile={profile}
        savedPlaces={savedPlaces}
        activeTarget={activeTarget}
        isLoading={isLoading}
        onExploreCity={handleExploreCity}
        onSelectSavedPlace={handleSelectSavedPlace}
        onUseGeolocation={handleUseGeolocation}
        onOpenPlacesModal={() => setIsPlacesOpen(true)}
        onOpenSetupModal={() => setIsSetupOpen(true)}
        onChangeLanguage={handleLanguageChange}
        onOpenProfile={() => setIsDrawerOpen(true)}
      />

      {isLoading && (
        <div
          aria-label="Loading updated air quality and routine"
          className="h-1 w-full overflow-hidden bg-slate-900"
        >
          <div className="skeleton-shimmer h-full w-full bg-teal-400/60" />
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 pt-6 pb-24 sm:px-6 md:pb-12">
        {activeTarget.kind === 'live' &&
          timeline?.travel_alert?.away_from_home === true && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
              <span>{timeline.travel_alert.summary}</span>
              <span className="tabular-nums font-semibold text-amber-200">
                Here: NAQI {timeline.travel_alert.current_naqi} ·{' '}
                {timeline.travel_alert.home_label}: NAQI{' '}
                {timeline.travel_alert.home_naqi}
              </span>
            </div>
          )}

        {activeTarget.kind === 'explore' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-400/20 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-100">
            <span>
              Exploring <strong>{activeTarget.label}</strong>
            </span>
            <button
              type="button"
              onClick={handleReturnFromExplore}
              className="font-semibold text-teal-300 underline-offset-2 hover:underline"
            >
              {homePlace !== null
                ? `Return to ${homePlace.label}`
                : 'Return to Live Location'}
            </button>
          </div>
        )}

        <div aria-live="polite" className="space-y-6">
          {errorMessage !== '' && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-950/60 p-4 text-sm text-rose-100"
            >
              {errorMessage}
            </div>
          )}

          {isLoading ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="skeleton-shimmer h-64 rounded-2xl border border-white/10 lg:col-span-5" />
                <div className="skeleton-shimmer h-64 rounded-2xl border border-white/10 lg:col-span-7" />
              </div>
              <div className="skeleton-shimmer h-56 rounded-2xl border border-white/10" />
              <div className="skeleton-shimmer h-72 rounded-2xl border border-white/10" />
            </div>
          ) : (
            conditions !== null &&
            plan !== null && (
              <>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <section
                    aria-labelledby="hero-naqi-heading"
                    className="surface-card relative min-h-[260px] overflow-hidden rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-6 lg:col-span-5"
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
                            {getTargetHeading(activeTarget, conditions)}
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
                          {getSensorProvenanceLabel(conditions)}
                        </span>
                      </div>

                      <div className="my-4">
                        <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
                          CPCB NAQI
                        </p>
                        <div className="mt-1 flex flex-wrap items-baseline gap-3">
                          <span className="tabular-nums text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
                            {conditions.naqi.index}
                          </span>
                          <span
                            className={`rounded-full border px-3 py-1 text-xs font-bold ${getNaqiBadgeClass(conditions.naqi.category)}`}
                          >
                            {conditions.naqi.category}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-xs">
                        <span className="tabular-nums font-semibold text-teal-300">
                          {conditions.naqi.who_pm25_multiple !== null
                            ? `${conditions.naqi.who_pm25_multiple}× WHO 2021`
                            : 'WHO ratio N/A'}
                        </span>
                        <span className="tabular-nums text-slate-300">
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

                <QuickVerdictCard
                  locationKey={
                    activeTarget.kind === 'live'
                      ? `live:${activeTarget.lat},${activeTarget.lon}`
                      : activeTarget.kind === 'saved_place'
                        ? `place:${activeTarget.place.id}`
                        : `explore:${activeTarget.city}`
                  }
                  city={
                    activeTarget.kind === 'explore'
                      ? activeTarget.city
                      : undefined
                  }
                  lat={
                    activeTarget.kind === 'live'
                      ? activeTarget.lat
                      : activeTarget.kind === 'saved_place'
                        ? activeTarget.place.lat
                        : activeTarget.lat ?? conditions.location.lat
                  }
                  lon={
                    activeTarget.kind === 'live'
                      ? activeTarget.lon
                      : activeTarget.kind === 'saved_place'
                        ? activeTarget.place.lon
                        : activeTarget.lon ?? conditions.location.lon
                  }
                  getAuthHeaders={getAuthHeaders}
                />

                <PlaceTimelineCard
                  savedPlaces={savedPlaces}
                  timeline={timeline}
                  isLoading={isTimelineLoading}
                  activePlaceId={
                    activeTarget.kind === 'saved_place'
                      ? activeTarget.place.id
                      : null
                  }
                  onOpenPlacesModal={() => setIsPlacesOpen(true)}
                  onSelectPlace={handleSelectSavedPlace}
                />

                <HouseholdShield memberAlerts={plan.member_alerts ?? []} />

                <ForecastStrip hourlyWindow={conditions.hourly_window} />

                <ExposureMemoryCard
                  userId={userId}
                  isAuthenticated={isAuthenticated}
                  conditions={conditions}
                  memory={memory}
                  onCheckInSuccess={handleCheckInSuccess}
                />

                <RoutinePanel
                  plan={plan}
                  displayName={profile.displayName}
                />
              </>
            )
          )}
        </div>
      </main>

      <footer className="border-t border-white/[0.08] bg-slate-950/80 pb-20 md:pb-0">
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

      <MobileNav
        activeTab={activeMobileTab}
        onSelectToday={() => {
          setIsPlacesOpen(false);
          setIsSetupOpen(false);
          setIsDrawerOpen(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenPlaces={() => {
          setIsSetupOpen(false);
          setIsDrawerOpen(false);
          setIsPlacesOpen(true);
        }}
        onOpenHousehold={() => {
          setIsPlacesOpen(false);
          setIsDrawerOpen(false);
          setIsSetupOpen(true);
        }}
        onOpenProfile={() => {
          setIsPlacesOpen(false);
          setIsSetupOpen(false);
          setIsDrawerOpen(true);
        }}
      />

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

      <PlacesModal
        isOpen={isPlacesOpen}
        places={savedPlaces}
        onClose={() => setIsPlacesOpen(false)}
        onPlacesChanged={setSavedPlaces}
        onSelectPlace={handleSelectSavedPlace}
      />

      <SetupModal
        isOpen={isSetupOpen}
        initialSetup={accountSetup}
        savedPlaces={savedPlaces}
        language={profile.language}
        displayName={profile.displayName}
        onClose={() => setIsSetupOpen(false)}
        onSaved={handleSetupSaved}
      />
    </div>
  );
}
