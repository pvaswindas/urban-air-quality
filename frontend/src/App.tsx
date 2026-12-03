import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AssistantDrawer } from './components/AssistantDrawer';
import { LocationSwitcherSheet } from './components/LocationSwitcherSheet';
import { ProfileDrawer } from './components/ProfileDrawer';
import {
  createSavedPlace,
  deleteSavedAssistantPlan,
  fetchAccountMe,
  fetchMemory,
  fetchPlaceTimeline,
  fetchSavedAssistantPlans,
  fetchSavedPlaces,
  generatePlan,
  reverseGeocode,
  saveAccountSetup,
  saveAssistantPlan,
  syncProfileToMemory,
} from './lib/api';
import { useAuth } from './lib/auth';
import { distanceKm } from './lib/geo';
import {
  COARSE_GPS_ACCURACY_METERS,
  getAccuratePosition,
  loadConfirmedLocation,
  saveConfirmedLocation,
} from './lib/location';
import { useDisplayPreferences } from './lib/preferences';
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
  LifestyleActivity,
  LocationCandidate,
  MapStation,
  MemoryResponse,
  PlanDayType,
  PlanRequest,
  PlanResponse,
  SavedAssistantPlan,
  SavedPlace,
  TimelineResponse,
  UserSetup,
} from './types/conditions';
import type { AppView, LocationTarget, UserProfile } from './types/profile';
import { ContactView } from './views/ContactView';
import { DayPlanView } from './views/DayPlanView';
import { HouseholdView } from './views/HouseholdView';
import { LandingView } from './views/LandingView';
import { NotFoundView } from './views/NotFoundView';
import {
  OnboardingView,
  type WelcomeCompletionPayload,
} from './views/OnboardingView';
import { PlacesView } from './views/PlacesView';
import { PrivacyView } from './views/PrivacyView';
import { ProfileView } from './views/ProfileView';
import { TermsView } from './views/TermsView';
import { TodaySkeleton, TodayView } from './views/TodayView';

const AirQualityMapModal = lazy(() =>
  import('./components/AirQualityMapModal').then((m) => ({
    default: m.AirQualityMapModal,
  })),
);

function parseCurrentView(): AppView {
  const path = window.location.pathname;
  if (path === '/profile') {
    return 'profile';
  }
  if (path !== '/' && path !== '/index.html') {
    return 'not_found';
  }
  const raw = window.location.hash.replace(/^#/, '').toLowerCase();
  if (raw === '' || raw === 'today' || raw === 'landing' || raw === 'onboarding') {
    return 'today';
  }
  if (raw === 'day-plan') {
    return 'plan';
  }
  if (
    raw === 'plan' ||
    raw === 'places' ||
    raw === 'household' ||
    raw === 'profile' ||
    raw === 'privacy' ||
    raw === 'terms' ||
    raw === 'contact'
  ) {
    return raw;
  }
  return 'not_found';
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
  if (target.lat !== undefined && target.lon !== undefined) {
    return target.label;
  }
  return conditions.location.admin1 !== null
    ? `${conditions.location.name}, ${conditions.location.admin1}`
    : conditions.location.name;
}

function resolveDisplayCityName(
  target: LocationTarget | null,
  conditions: ConditionsResponse | null,
): string {
  if (conditions === null) {
    return '';
  }
  if (
    conditions.location.country !== 'Unknown' &&
    conditions.location.name.trim() !== ''
  ) {
    return conditions.location.name;
  }
  if (target?.kind === 'saved_place') {
    return target.place.city;
  }
  if (target?.kind === 'live' || target?.kind === 'explore') {
    return target.city;
  }
  return conditions.location.name;
}

/**
 * Root VayuSaathi application shell with multi-theme support, responsive navigation,
 * global location search, AI assistant FAB + drawer, and `/profile` route.
 */
export function App(): JSX.Element {
  const { activeUserId, authReady, getAuthHeaders } = useAuth();
  const { gpsAutoRefresh, resetDisplayPreferences } = useDisplayPreferences();
  const userId = activeUserId;
  const initialSaved = loadSavedProfile();

  const [profile, setProfile] = useState<UserProfile>(
    () => initialSaved ?? getDefaultProfile(),
  );
  const [showLanding, setShowLanding] = useState<boolean>(
    () =>
      window.location.hash.toLowerCase() === '#landing' ||
      (initialSaved === null && window.location.hash.toLowerCase() !== '#onboarding'),
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => window.location.hash.toLowerCase() === '#onboarding',
  );
  const [activeView, setActiveView] = useState<AppView>(() =>
    parseCurrentView(),
  );
  const [dayType, setDayType] = useState<PlanDayType>(() => {
    const day = new Date().getDay();
    return day === 0 || day === 6 ? 'weekend' : 'weekday';
  });
  const [selectedMemberFilter, setSelectedMemberFilter] = useState<
    string | null
  >(null);

  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [isLocationSearchOpen, setIsLocationSearchOpen] =
    useState<boolean>(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState<boolean>(false);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState<
    string | null
  >(null);
  const [isMapOpen, setIsMapOpen] = useState<boolean>(false);
  const [mapInitialStations, setMapInitialStations] = useState<MapStation[]>(
    [],
  );
  const [mapSelectedStation, setMapSelectedStation] =
    useState<MapStation | null>(null);
  const [savedAssistantPlans, setSavedAssistantPlans] = useState<
    SavedAssistantPlan[]
  >([]);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [accountSetup, setAccountSetup] = useState<UserSetup | null>(null);
  const [timeline, setTimeline] = useState<TimelineResponse | null>(null);
  const [isTimelineLoading, setIsTimelineLoading] = useState<boolean>(false);
  const [isSearchPreview, setIsSearchPreview] = useState<boolean>(false);
  const [isSavingPreviewPlace, setIsSavingPreviewPlace] =
    useState<boolean>(false);

  const [activeTarget, setActiveTarget] = useState<LocationTarget | null>(
    () => {
      if (initialSaved === null || initialSaved.homeCity.trim() === '') {
        return null;
      }
      const label =
        initialSaved.homeAdmin1 !== null &&
        initialSaved.homeAdmin1 !== undefined &&
        initialSaved.homeAdmin1.trim() !== ''
          ? `${initialSaved.homeCity}, ${initialSaved.homeAdmin1}`
          : initialSaved.homeCity;
      return {
        kind: 'explore',
        city: initialSaved.homeCity,
        lat: initialSaved.homeLat,
        lon: initialSaved.homeLon,
        label,
      };
    },
  );

  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [memory, setMemory] = useState<MemoryResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialSaved !== null && initialSaved.homeCity.trim() !== '',
  );
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [gpsFallbackNotice, setGpsFallbackNotice] = useState<string | null>(
    null,
  );
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastLiveCoordsRef = useRef<{
    lat: number;
    lon: number;
    checkedAt: number;
    accuracyMeters?: number;
  } | null>(null);
  const lastWatchCheckAtRef = useRef<number>(0);

  useEffect(() => {
    const onRouteChange = (): void => {
      const hash = window.location.hash.toLowerCase();
      if (hash === '#landing') {
        setShowOnboarding(false);
        setShowLanding(true);
      } else if (hash === '#onboarding') {
        setShowLanding(false);
        setShowOnboarding(true);
      }
      setActiveView(parseCurrentView());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);
    return () => {
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('popstate', onRouteChange);
    };
  }, []);

  const handleSelectView = useCallback((view: AppView): void => {
    setActiveView(view);
    if (view === 'profile') {
      if (window.location.pathname !== '/profile') {
        window.history.pushState(null, '', '/profile');
      }
    } else {
      const targetHash = `#${view}`;
      if (
        window.location.pathname !== '/' &&
        window.location.pathname !== '/index.html'
      ) {
        window.history.pushState(null, '', `/${targetHash}`);
      } else if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (
        event.key !== '/' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target !== null) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (
        showLanding ||
        showOnboarding ||
        isLocationSearchOpen ||
        isAssistantOpen ||
        isDrawerOpen ||
        isMapOpen
      ) {
        return;
      }
      event.preventDefault();
      setIsLocationSearchOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    isAssistantOpen,
    isDrawerOpen,
    isLocationSearchOpen,
    isMapOpen,
    showLanding,
    showOnboarding,
  ]);

  const fetchPlanFor = useCallback(
    async (target: LocationTarget, activeProfile: UserProfile): Promise<void> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsLoading(true);
      setErrorMessage('');

      const resolvedLocationLabel =
        target.kind === 'saved_place'
          ? `${target.place.label} · ${target.place.city}`
          : target.kind === 'live'
            ? target.areaName !== null && target.areaName.trim() !== ''
              ? `${target.areaName}, ${target.city}`
              : target.city
            : target.label;

      const activeCustomRoutines = activeProfile.customRoutines ?? [];

      const payload: PlanRequest = {
        ...(target.kind === 'live'
          ? { lat: target.lat, lon: target.lon }
          : target.kind === 'saved_place'
            ? { lat: target.place.lat, lon: target.place.lon }
            : target.lat !== undefined && target.lon !== undefined
              ? { lat: target.lat, lon: target.lon }
              : { city: target.city }),
        location_label: resolvedLocationLabel,
        persona: activeProfile.persona,
        activities: activeProfile.activities,
        ...(activeCustomRoutines.length > 0
          ? { custom_routines: activeCustomRoutines }
          : {}),
        indoor_heating: activeProfile.indoorHeating,
        has_air_purifier: activeProfile.hasAirPurifier,
        language: activeProfile.language,
        day_type: dayType,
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
    [dayType, getAuthHeaders],
  );

  useEffect(() => {
    if (!authReady) {
      return;
    }
    const controller = new AbortController();
    void getAuthHeaders()
      .then(async (headers) => {
        const [memRes, places, me, plans] = await Promise.all([
          fetchMemory(userId, controller.signal, headers).catch(() => null),
          fetchSavedPlaces(headers, controller.signal),
          fetchAccountMe(headers, controller.signal),
          fetchSavedAssistantPlans(headers, controller.signal).catch(() => []),
        ]);
        if (!controller.signal.aborted) {
          if (memRes !== null) {
            setMemory(memRes);
          }
          setSavedPlaces(places);
          setAccountSetup(me.setup);
          setSavedAssistantPlans(plans);

          const fallbackPlace =
            places.find((p) => p.is_default) ??
            places[0] ??
            me.setup?.saved_places.find((p) => p.is_default) ??
            me.setup?.saved_places[0] ??
            null;
          if (me.setup !== null && fallbackPlace !== null) {
            setShowLanding(false);
            setShowOnboarding(false);
            setActiveTarget((prev) =>
              prev ?? { kind: 'saved_place', place: fallbackPlace },
            );
            setProfile((prev) => {
              if (prev.homeCity.trim() !== '') {
                return prev;
              }
              const hydrated: UserProfile = {
                ...prev,
                displayName: me.setup?.display_name ?? prev.displayName,
                homeCity: fallbackPlace.city,
                homeLat: fallbackPlace.lat,
                homeLon: fallbackPlace.lon,
                onboardingCompleted: true,
                customRoutines:
                  me.setup?.lifestyle.activities &&
                  me.setup.lifestyle.activities.length > 0
                    ? me.setup.lifestyle.activities
                    : (prev.customRoutines ?? []),
                language: 'en',
              };
              saveProfile(hydrated);
              return hydrated;
            });
          }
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
    if (!authReady || activeTarget === null) {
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
      activeTarget?.kind === 'live'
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
    setGpsFallbackNotice(null);
    setIsSearchPreview(true);
    setActiveTarget({ kind: 'explore', city, label: city });
    if (
      activeView !== 'today' &&
      activeView !== 'plan'
    ) {
      handleSelectView('today');
    }
  };

  const handleExploreLocation = (candidate: LocationCandidate): void => {
    setGpsFallbackNotice(null);
    setIsSearchPreview(true);
    const label =
      candidate.admin1 !== null && candidate.admin1.trim() !== ''
        ? `${candidate.name}, ${candidate.admin1}`
        : candidate.name;
    saveConfirmedLocation({
      city: candidate.name,
      lat: candidate.lat,
      lon: candidate.lon,
      label,
    });
    setActiveTarget({
      kind: 'explore',
      city: candidate.name,
      lat: candidate.lat,
      lon: candidate.lon,
      label,
    });
    if (
      activeView !== 'today' &&
      activeView !== 'plan'
    ) {
      handleSelectView('today');
    }
  };

  const handleSelectSavedPlace = (place: SavedPlace): void => {
    setGpsFallbackNotice(null);
    setIsSearchPreview(false);
    saveConfirmedLocation({
      city: place.city,
      lat: place.lat,
      lon: place.lon,
      label: place.area_name ?? place.city,
    });
    setActiveTarget({ kind: 'saved_place', place });
    handleSelectView('today');
  };

  const applyLivePosition = useCallback(
    (
      rawLat: number,
      rawLon: number,
      navigateToToday: boolean,
      accuracyMeters?: number,
    ): void => {
      const isCoarseFix =
        accuracyMeters !== undefined &&
        accuracyMeters > COARSE_GPS_ACCURACY_METERS;
      const prev = lastLiveCoordsRef.current;
      const hasRecentAccurateFix =
        prev !== null &&
        prev.accuracyMeters !== undefined &&
        prev.accuracyMeters <= COARSE_GPS_ACCURACY_METERS &&
        Date.now() - prev.checkedAt < 900_000;

      if (isCoarseFix && hasRecentAccurateFix) {
        setGpsFallbackNotice(
          'Browser returned an approximate network location; keeping your accurate GPS position.',
        );
        return;
      }

      const defaultPlace = savedPlaces.find((p) => p.is_default) ?? savedPlaces[0];
      if (isCoarseFix && defaultPlace !== undefined) {
        setActiveTarget({ kind: 'saved_place', place: defaultPlace });
        setGpsFallbackNotice(
          `Browser location was approximate; showing your default place (${defaultPlace.label}).`,
        );
        if (navigateToToday) {
          handleSelectView('today');
        }
        return;
      }

      const confirmed = loadConfirmedLocation();
      if (isCoarseFix && confirmed !== null) {
        setActiveTarget({
          kind: 'explore',
          city: confirmed.city,
          lat: confirmed.lat,
          lon: confirmed.lon,
          label: confirmed.label,
        });
        setGpsFallbackNotice(
          `Browser location was approximate; showing ${confirmed.city}.`,
        );
        if (navigateToToday) {
          handleSelectView('today');
        }
        return;
      }

      const lat = Number(rawLat.toFixed(5));
      const lon = Number(rawLon.toFixed(5));
      lastLiveCoordsRef.current = {
        lat,
        lon,
        checkedAt: Date.now(),
        accuracyMeters,
      };
      setGpsFallbackNotice(
        isCoarseFix
          ? `Approximate network location (~${Math.max(1, Math.round(accuracyMeters / 1000))} km accuracy).`
          : null,
      );
      setIsSearchPreview(false);
      setErrorMessage('');
      void reverseGeocode(lat, lon)
        .then((rev) => {
          const baseLabel = rev.area_name ?? rev.city;
          setActiveTarget({
            kind: 'live',
            lat,
            lon,
            areaName: rev.area_name,
            city: isCoarseFix ? `Approx · ${rev.city}` : rev.city,
            label: isCoarseFix ? `Approx · ${baseLabel}` : baseLabel,
          });
          if (navigateToToday) {
            handleSelectView('today');
          }
        })
        .catch(() => {
          setActiveTarget({
            kind: 'live',
            lat,
            lon,
            areaName: null,
            city: isCoarseFix ? 'Approx · Current Location' : 'Current Location',
            label: isCoarseFix ? 'Approx · Current Location' : 'Current Location',
          });
          if (navigateToToday) {
            handleSelectView('today');
          }
        });
    },
    [handleSelectView, savedPlaces],
  );

  const handleSilentGpsFallback = useCallback((): void => {
    setIsLoading(false);
    setErrorMessage('');
    setIsSearchPreview(false);
    const defaultPlace =
      savedPlaces.find((p) => p.is_default) ?? savedPlaces[0];
    if (defaultPlace !== undefined) {
      setActiveTarget({ kind: 'saved_place', place: defaultPlace });
      setGpsFallbackNotice(
        `Live GPS is off. Showing your default place (${defaultPlace.label}). Enable location anytime in browser settings.`,
      );
      return;
    }
    if (profile.homeCity.trim() !== '') {
      setActiveTarget({
        kind: 'explore',
        city: profile.homeCity,
        lat: profile.homeLat,
        lon: profile.homeLon,
        label: profile.homeCity,
      });
      setGpsFallbackNotice(
        `Live GPS is off. Showing ${profile.homeCity}. Enable location anytime in browser settings.`,
      );
      return;
    }
    setGpsFallbackNotice(
      'Live GPS is off. Search a city or save a place to view local air quality.',
    );
  }, [savedPlaces, profile.homeCity, profile.homeLat, profile.homeLon]);

  const handleUseGeolocation = (): void => {
    if (!('geolocation' in navigator)) {
      handleSilentGpsFallback();
      return;
    }
    setIsLoading(true);
    setErrorMessage('');
    void getAccuratePosition({
      settleMs: 3500,
      desiredAccuracyMeters: 500,
      timeoutMs: 10_000,
    })
      .then((coords) => {
        applyLivePosition(
          coords.latitude,
          coords.longitude,
          true,
          coords.accuracy,
        );
      })
      .catch(() => {
        handleSilentGpsFallback();
      });
  };

  useEffect(() => {
    if (
      !gpsAutoRefresh ||
      activeTarget?.kind !== 'live' ||
      !('geolocation' in navigator)
    ) {
      return;
    }
    if (lastLiveCoordsRef.current === null) {
      lastLiveCoordsRef.current = {
        lat: activeTarget.lat,
        lon: activeTarget.lon,
        checkedAt: Date.now(),
      };
    }

    const handleCoordsUpdate = (coords: GeolocationCoordinates): void => {
      const prev = lastLiveCoordsRef.current;
      if (prev === null) {
        applyLivePosition(
          coords.latitude,
          coords.longitude,
          false,
          coords.accuracy,
        );
        return;
      }
      const movedKm = distanceKm(
        prev.lat,
        prev.lon,
        coords.latitude,
        coords.longitude,
      );
      if (movedKm > 2.0) {
        applyLivePosition(
          coords.latitude,
          coords.longitude,
          false,
          coords.accuracy,
        );
      } else {
        lastLiveCoordsRef.current = { ...prev, checkedAt: Date.now() };
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastWatchCheckAtRef.current < 30_000) {
          return;
        }
        lastWatchCheckAtRef.current = now;
        handleCoordsUpdate(pos.coords);
      },
      () => {
        // Ignore background watch errors silently.
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    );

    const onVisibilityChange = (): void => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const lastChecked = lastLiveCoordsRef.current?.checkedAt ?? 0;
      if (Date.now() - lastChecked < 120_000) {
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          handleCoordsUpdate(pos.coords);
        },
        () => {
          // Ignore silent background refresh errors.
        },
        { timeout: 8000 },
      );
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    gpsAutoRefresh,
    activeTarget?.kind,
    activeTarget?.kind === 'live' ? activeTarget.lat : 0,
    activeTarget?.kind === 'live' ? activeTarget.lon : 0,
    applyLivePosition,
  ]);

  const handleSavePreviewPlace = async (): Promise<void> => {
    if (activeTarget?.kind !== 'explore' || isSavingPreviewPlace) {
      return;
    }
    const lat = activeTarget.lat ?? plan?.conditions.location.lat;
    const lon = activeTarget.lon ?? plan?.conditions.location.lon;
    if (lat === undefined || lon === undefined) {
      handleSelectView('places');
      return;
    }
    setIsSavingPreviewPlace(true);
    try {
      const headers = await getAuthHeaders();
      const updated = await createSavedPlace(headers, {
        label: activeTarget.city,
        category: 'custom',
        city: activeTarget.city,
        area_name: plan?.conditions.location.area_name ?? null,
        lat,
        lon,
        is_default: savedPlaces.length === 0,
      });
      setSavedPlaces(updated);
      const created =
        updated.find(
          (p) =>
            p.city.toLowerCase() === activeTarget.city.toLowerCase() &&
            Math.abs(p.lat - lat) < 0.01 &&
            Math.abs(p.lon - lon) < 0.01,
        ) ?? updated[updated.length - 1];
      if (created !== undefined) {
        saveConfirmedLocation({
          city: created.city,
          lat: created.lat,
          lon: created.lon,
          label: created.area_name ?? created.city,
        });
        setActiveTarget({ kind: 'saved_place', place: created });
      }
      setIsSearchPreview(false);
    } catch {
      handleSelectView('places');
    } finally {
      setIsSavingPreviewPlace(false);
    }
  };

  const handleSaveProfile = (updated: UserProfile): void => {
    const cityChanged =
      updated.homeCity.trim().toLowerCase() !==
      profile.homeCity.trim().toLowerCase();
    const nextProfile: UserProfile = {
      ...updated,
      homeLat: cityChanged ? undefined : updated.homeLat,
      homeLon: cityChanged ? undefined : updated.homeLon,
      homeAdmin1: cityChanged ? null : updated.homeAdmin1,
      onboardingCompleted: true,
    };
    setProfile(nextProfile);
    saveProfile(nextProfile);
    setIsDrawerOpen(false);
    setIsSearchPreview(false);
    if (nextProfile.homeCity.trim() !== '') {
      setActiveTarget({
        kind: 'explore',
        city: nextProfile.homeCity,
        lat: nextProfile.homeLat,
        lon: nextProfile.homeLon,
        label: nextProfile.homeCity,
      });
    }
    void getAuthHeaders()
      .then((headers) =>
        syncProfileToMemory(userId, toSyncedProfile(nextProfile), headers),
      )
      .then((res) => setMemory(res))
      .catch(() => {
        // Keep localStorage as instant cache if background sync fails.
      });
  };

  const handleWelcomeComplete = (payload: WelcomeCompletionPayload): void => {
    const onboardingActivities = payload.setup.lifestyle.activities;
    const updatedProfile: UserProfile = {
      ...profile,
      displayName: payload.displayName,
      homeCity: payload.location.city,
      homeLat: payload.location.lat,
      homeLon: payload.location.lon,
      homeAdmin1: payload.location.admin1,
      onboardingCompleted: true,
      persona: payload.persona,
      hasAirPurifier: payload.hasAirPurifier,
      customRoutines: onboardingActivities,
      activities:
        onboardingActivities.length > 0
          ? onboardingActivities.map((a) => a.name)
          : profile.activities,
    };
    setProfile(updatedProfile);
    saveProfile(updatedProfile);
    setAccountSetup(payload.setup);
    setSavedPlaces(payload.savedPlaces);
    setShowLanding(false);
    setShowOnboarding(false);
    setIsSearchPreview(false);
    handleSelectView('today');

    if (payload.location.source === 'gps') {
      setActiveTarget({
        kind: 'live',
        lat: payload.location.lat,
        lon: payload.location.lon,
        areaName: payload.location.areaName,
        city: payload.location.city,
        label: payload.location.areaName ?? payload.location.city,
      });
    } else if (payload.savedPlaces.length > 0) {
      const place = payload.savedPlaces[0];
      saveConfirmedLocation({
        city: place.city,
        lat: place.lat,
        lon: place.lon,
        label: place.area_name ?? place.city,
      });
      setActiveTarget({
        kind: 'saved_place',
        place,
      });
    } else {
      const label =
        payload.location.admin1 !== null && payload.location.admin1.trim() !== ''
          ? `${payload.location.city}, ${payload.location.admin1}`
          : payload.location.city;
      saveConfirmedLocation({
        city: payload.location.city,
        lat: payload.location.lat,
        lon: payload.location.lon,
        label,
      });
      setActiveTarget({
        kind: 'explore',
        city: payload.location.city,
        lat: payload.location.lat,
        lon: payload.location.lon,
        label,
      });
    }

    void getAuthHeaders()
      .then((headers) =>
        syncProfileToMemory(userId, toSyncedProfile(updatedProfile), headers),
      )
      .then((res) => setMemory(res))
      .catch(() => {
        // Keep localStorage as instant cache if background sync fails.
      });
  };

  const handleResetProfile = (): void => {
    const defaults = resetProfile();
    setProfile(defaults);
    setIsDrawerOpen(false);
    setIsSearchPreview(false);
    setActiveTarget(null);
    setPlan(null);
    setShowLanding(false);
    setShowOnboarding(true);
  };

  const handleClearLocalData = (): void => {
    resetDisplayPreferences();
    handleResetProfile();
  };

  const handleOpenLanding = useCallback((): void => {
    setIsDrawerOpen(false);
    setShowOnboarding(false);
    handleSelectView('today');
    setShowLanding(true);
  }, [handleSelectView]);

  const handleStartSetup = useCallback((): void => {
    setShowLanding(false);
    setShowOnboarding(true);
  }, []);

  const handleTryLiveWithoutSetup = useCallback((): void => {
    setShowLanding(false);
    setShowOnboarding(false);
    setIsSearchPreview(false);
    handleSelectView('today');
    if (activeTarget !== null) {
      return;
    }
    setGpsFallbackNotice(null);
    setErrorMessage('');
    setIsLoading(true);
    const applyGuestDefaultCity = (): void => {
      setActiveTarget({
        kind: 'explore',
        city: 'Bengaluru',
        lat: 12.9716,
        lon: 77.5946,
        label: 'Bengaluru, Karnataka',
      });
      setGpsFallbackNotice(
        'Exploring Bengaluru live. Search any city or allow location above anytime.',
      );
    };
    if (!('geolocation' in navigator)) {
      applyGuestDefaultCity();
      return;
    }
    void getAccuratePosition({
      settleMs: 2000,
      desiredAccuracyMeters: 500,
      timeoutMs: 4000,
    })
      .then((coords) => {
        applyLivePosition(
          coords.latitude,
          coords.longitude,
          true,
          coords.accuracy,
        );
      })
      .catch(() => {
        applyGuestDefaultCity();
      });
  }, [activeTarget, applyLivePosition, handleSelectView]);

  const handleCheckInSuccess = (updatedMemory: MemoryResponse): void => {
    setMemory(updatedMemory);
    if (activeTarget !== null) {
      void fetchPlanFor(activeTarget, profile);
    }
  };

  const handleSetupSaved = (updatedAccount: AccountResponse): void => {
    setAccountSetup(updatedAccount.setup);
    const syncedActs = updatedAccount.setup?.lifestyle.activities ?? [];
    if (
      JSON.stringify(profile.customRoutines ?? []) !==
      JSON.stringify(syncedActs)
    ) {
      const nextProfile: UserProfile = {
        ...profile,
        customRoutines: syncedActs,
      };
      setProfile(nextProfile);
      saveProfile(nextProfile);
    }
    const validNames = new Set(
      (updatedAccount.setup?.members ?? []).map((m) => m.name),
    );
    if (
      selectedMemberFilter !== null &&
      !validNames.has(selectedMemberFilter)
    ) {
      setSelectedMemberFilter(null);
    }
    if (activeTarget !== null) {
      void fetchPlanFor(activeTarget, {
        ...profile,
        customRoutines: syncedActs,
      });
    }
  };

  const handleUpdateRoutines = useCallback(
    (nextRoutines: LifestyleActivity[]): void => {
      const updatedProfile: UserProfile = {
        ...profile,
        customRoutines: nextRoutines,
      };
      setProfile(updatedProfile);
      saveProfile(updatedProfile);

      const nextSetup: UserSetup =
        accountSetup !== null
          ? {
              ...accountSetup,
              lifestyle: {
                ...accountSetup.lifestyle,
                activities: nextRoutines,
              },
            }
          : {
              display_name:
                profile.displayName.trim() !== ''
                  ? profile.displayName.trim()
                  : null,
              language: profile.language,
              members: [],
              home_gear: {
                indoor_devices: profile.hasAirPurifier ? ['hepa_purifier'] : [],
                personal_gear: [],
                heating_cooking: [],
                custom_items: [],
              },
              lifestyle: {
                living_setup: 'alone',
                pets: [],
                work_mode: 'office',
                commute_mode: 'none',
                wake_time: '07:00',
                sleep_time: '23:00',
                activities: nextRoutines,
              },
              saved_places: savedPlaces,
            };

      setAccountSetup(nextSetup);
      void getAuthHeaders()
        .then((headers) => saveAccountSetup(headers, nextSetup))
        .then((savedAcc) => {
          if (savedAcc.setup !== null) {
            setAccountSetup(savedAcc.setup);
          }
        })
        .catch(() => {
          // Keep localStorage routine updates if backend sync transiently fails.
        });
    },
    [accountSetup, getAuthHeaders, profile, savedPlaces],
  );

  const handleOpenAssistant = useCallback((initialPrompt?: string): void => {
    setAssistantInitialPrompt(initialPrompt ?? null);
    setIsAssistantOpen(true);
  }, []);

  const handleClearInitialPrompt = useCallback((): void => {
    setAssistantInitialPrompt(null);
  }, []);

  const handleSaveAssistantPlan = useCallback(
    async (planCard: SavedAssistantPlan): Promise<void> => {
      const headers = await getAuthHeaders();
      const updated = await saveAssistantPlan(planCard, headers);
      setSavedAssistantPlans(updated);
    },
    [getAuthHeaders],
  );

  const handleDeleteAssistantPlan = useCallback(
    async (planId: string): Promise<void> => {
      try {
        const headers = await getAuthHeaders();
        const updated = await deleteSavedAssistantPlan(planId, headers);
        setSavedAssistantPlans(updated);
      } catch {
        // Keep current list if delete request fails transiently.
      }
    },
    [getAuthHeaders],
  );

  const rawConditions = plan?.conditions ?? null;
  const resolvedCityName = resolveDisplayCityName(activeTarget, rawConditions);
  const conditions =
    rawConditions !== null
      ? {
          ...rawConditions,
          location: {
            ...rawConditions.location,
            name: resolvedCityName,
          },
        }
      : null;

  const livingSetup = accountSetup?.lifestyle.living_setup ?? 'alone';
  const members = accountSetup?.members ?? [];
  const hasOtherMembers = members.some((m) => m.relationship !== 'self');
  const isSoloMode =
    livingSetup === 'alone' && members.length <= 1 && !hasOtherMembers;

  const isStaticOrFallbackView =
    activeView === 'privacy' ||
    activeView === 'terms' ||
    activeView === 'contact' ||
    activeView === 'not_found';

  if (showLanding && !isStaticOrFallbackView) {
    return (
      <LandingView
        hasActiveDashboard={activeTarget !== null}
        onStartSetup={handleStartSetup}
        onTryLiveWithoutSetup={handleTryLiveWithoutSetup}
        onOpenView={handleSelectView}
      />
    );
  }

  if (showOnboarding && activeTarget === null && !isStaticOrFallbackView) {
    return (
      <OnboardingView
        initialLanguage={profile.language}
        initialProfile={profile}
        existingPlaces={savedPlaces}
        onComplete={handleWelcomeComplete}
        onSkipToGuest={handleTryLiveWithoutSetup}
      />
    );
  }

  const headingText =
    activeTarget !== null && conditions !== null
      ? getTargetHeading(activeTarget, conditions)
      : '';

  const showAssistantFab =
    activeTarget !== null &&
    !isAssistantOpen &&
    !isMapOpen &&
    !isLocationSearchOpen &&
    !isDrawerOpen &&
    !showOnboarding &&
    !isStaticOrFallbackView;

  return (
    <>
      <AppShell
        activeView={activeView}
        displayName={profile.displayName}
        activeTarget={activeTarget}
        isSoloMode={isSoloMode}
        isLoading={isLoading}
        isSearchPreview={isSearchPreview}
        isSavingPreviewPlace={isSavingPreviewPlace}
        isLocationSearchOpen={isLocationSearchOpen}
        showAssistantFab={showAssistantFab}
        onSelectView={handleSelectView}
        onOpenLocationSearch={() => setIsLocationSearchOpen(true)}
        onOpenLanding={handleOpenLanding}
        onSavePreviewPlace={() => void handleSavePreviewPlace()}
        onReturnToLiveGps={handleUseGeolocation}
        onOpenAssistant={() => handleOpenAssistant()}
      >
        <div aria-live="polite" className="space-y-4 sm:space-y-6">
          {errorMessage !== '' && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-500/15 p-4 text-sm text-ink"
            >
              {errorMessage}
            </div>
          )}

          {activeView === 'today' && gpsFallbackNotice !== null && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-elevated px-4 py-2.5 text-xs text-ink-muted">
              <span>{gpsFallbackNotice}</span>
              <div className="flex items-center gap-2">
                {activeTarget?.kind === 'live' &&
                  activeTarget.label.startsWith('Approx ·') && (
                    <button
                      type="button"
                      onClick={() => setIsLocationSearchOpen(true)}
                      className="min-h-[30px] rounded-full border border-accent/60 bg-accent/15 px-3 py-1 font-semibold text-accent-text transition hover:bg-accent/25"
                    >
                      Set city
                    </button>
                  )}
                <button
                  type="button"
                  onClick={handleUseGeolocation}
                  className="min-h-[30px] rounded-full border border-line bg-card px-3 py-1 font-semibold text-ink transition hover:border-accent hover:text-accent-text"
                >
                  Retry GPS
                </button>
              </div>
            </div>
          )}

          {activeView === 'privacy' ? (
            <PrivacyView onGoToToday={() => handleSelectView('today')} />
          ) : activeView === 'terms' ? (
            <TermsView onGoToToday={() => handleSelectView('today')} />
          ) : activeView === 'contact' ? (
            <ContactView onGoToToday={() => handleSelectView('today')} />
          ) : activeView === 'not_found' ? (
            <NotFoundView onGoToToday={() => handleSelectView('today')} />
          ) : activeView === 'profile' ? (
            <ProfileView
              profile={profile}
              accountSetup={accountSetup}
              savedPlaces={savedPlaces}
              isSoloMode={isSoloMode}
              memberCount={members.length}
              onOpenHousehold={() => handleSelectView('household')}
              onOpenPlaces={() => handleSelectView('places')}
              onOpenProfileDrawer={() => setIsDrawerOpen(true)}
              onNavigateView={handleSelectView}
              onClearLocalData={handleClearLocalData}
            />
          ) : isLoading && (plan === null || activeView === 'today') ? (
            <TodaySkeleton />
          ) : (
            activeTarget !== null &&
            conditions !== null &&
            plan !== null && (
              <>
                {activeView === 'today' && (
                  <TodayView
                    activeTarget={activeTarget}
                    profile={profile}
                    accountSetup={accountSetup}
                    conditions={conditions}
                    plan={plan}
                    timeline={timeline}
                    headingText={headingText}
                    isSoloMode={isSoloMode}
                    selectedMemberFilter={selectedMemberFilter}
                    onSelectMemberFilter={setSelectedMemberFilter}
                    onOpenDayPlan={() => handleSelectView('plan')}
                    onOpenHousehold={() => handleSelectView('household')}
                    onOpenAssistant={handleOpenAssistant}
                    onOpenFullMap={(initialStations, selectedStation) => {
                      setMapInitialStations(initialStations);
                      setMapSelectedStation(selectedStation ?? null);
                      setIsMapOpen(true);
                    }}
                    getAuthHeaders={getAuthHeaders}
                  />
                )}

                {activeView === 'plan' && (
                  <DayPlanView
                    headingText={headingText}
                    conditions={conditions}
                    plan={plan}
                    profile={profile}
                    accountSetup={accountSetup}
                    isSoloMode={isSoloMode}
                    dayType={dayType}
                    isLoading={isLoading}
                    selectedMemberFilter={selectedMemberFilter}
                    savedPlans={savedAssistantPlans}
                    routines={
                      (accountSetup?.lifestyle.activities.length ?? 0) > 0
                        ? (accountSetup?.lifestyle.activities ?? [])
                        : (profile.customRoutines ?? [])
                    }
                    householdMembers={accountSetup?.members ?? []}
                    onChangeDayType={setDayType}
                    onSelectMemberFilter={setSelectedMemberFilter}
                    onUpdateRoutines={handleUpdateRoutines}
                    onGoToHousehold={() => handleSelectView('household')}
                    onOpenAssistant={handleOpenAssistant}
                    onDeleteSavedPlan={(planId) =>
                      void handleDeleteAssistantPlan(planId)
                    }
                  />
                )}

                {activeView === 'places' && (
                  <PlacesView
                    activeTarget={activeTarget}
                    conditions={conditions}
                    savedPlaces={savedPlaces}
                    timeline={timeline}
                    isTimelineLoading={isTimelineLoading}
                    gpsFallbackNotice={gpsFallbackNotice}
                    onUseGeolocation={handleUseGeolocation}
                    onExploreLocation={handleExploreLocation}
                    onSelectPlace={handleSelectSavedPlace}
                    onOpenToday={() => handleSelectView('today')}
                    onPlacesChanged={setSavedPlaces}
                  />
                )}

                {activeView === 'household' && (
                  <HouseholdView
                    initialSetup={accountSetup}
                    savedPlaces={savedPlaces}
                    profile={profile}
                    conditions={conditions}
                    memory={memory}
                    userId={userId}
                    isSoloMode={isSoloMode}
                    onSavedSetup={handleSetupSaved}
                    onCheckInSuccess={handleCheckInSuccess}
                    onGoToDayPlan={() => handleSelectView('plan')}
                  />
                )}
              </>
            )
          )}
        </div>
      </AppShell>

      {showOnboarding && !isStaticOrFallbackView && (
        <OnboardingView
          initialLanguage={profile.language}
          initialProfile={profile}
          existingPlaces={savedPlaces}
          onComplete={handleWelcomeComplete}
          onSkipToGuest={handleTryLiveWithoutSetup}
        />
      )}

      <LocationSwitcherSheet
        isOpen={isLocationSearchOpen}
        savedPlaces={savedPlaces}
        activeTarget={activeTarget}
        isLoading={isLoading}
        onClose={() => setIsLocationSearchOpen(false)}
        onExploreCity={handleExploreCity}
        onExploreLocation={handleExploreLocation}
        onSelectSavedPlace={handleSelectSavedPlace}
        onUseGeolocation={handleUseGeolocation}
        onOpenPlacesView={() => handleSelectView('places')}
      />

      <ProfileDrawer
        key={`${profile.homeCity}-${profile.persona}-${profile.language}-${isDrawerOpen ? 'open' : 'closed'}`}
        isOpen={isDrawerOpen}
        profile={profile}
        onClose={() => setIsDrawerOpen(false)}
        onSave={handleSaveProfile}
        onReset={handleResetProfile}
        onNavigate={handleSelectView}
      />

      {activeTarget !== null && (
        <AssistantDrawer
          isOpen={isAssistantOpen}
          onClose={() => setIsAssistantOpen(false)}
          initialPrompt={assistantInitialPrompt}
          onClearInitialPrompt={handleClearInitialPrompt}
          locationLabel={headingText}
          activeCity={
            activeTarget.kind === 'saved_place'
              ? activeTarget.place.city
              : activeTarget.kind === 'explore'
                ? activeTarget.city
                : undefined
          }
          activeLat={
            activeTarget.kind === 'live'
              ? activeTarget.lat
              : activeTarget.kind === 'saved_place'
                ? activeTarget.place.lat
                : (activeTarget.lat ?? undefined)
          }
          activeLon={
            activeTarget.kind === 'live'
              ? activeTarget.lon
              : activeTarget.kind === 'saved_place'
                ? activeTarget.place.lon
                : (activeTarget.lon ?? undefined)
          }
          dayType={dayType}
          language={profile.language}
          isSoloMode={isSoloMode}
          savedPlans={savedAssistantPlans}
          onSavePlan={handleSaveAssistantPlan}
          onViewDayPlan={() => {
            setIsAssistantOpen(false);
            handleSelectView('plan');
          }}
          getAuthHeaders={getAuthHeaders}
        />
      )}

      {isMapOpen && conditions !== null && (
        <Suspense fallback={null}>
          <AirQualityMapModal
            conditions={conditions}
            initialStations={mapInitialStations}
            initialSelectedStation={mapSelectedStation}
            onClose={() => setIsMapOpen(false)}
            onRecenterGps={handleUseGeolocation}
            onAskAssistantAboutArea={(areaName, naqi) => {
              setIsMapOpen(false);
              handleOpenAssistant(
                `What precautions should I take around ${areaName} where CPCB NAQI is ${naqi} right now?`,
              );
            }}
          />
        </Suspense>
      )}
    </>
  );
}
