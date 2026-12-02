import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Database,
  Download,
  FileText,
  HelpCircle,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useDisplayPreferences } from '../lib/preferences';
import { type ThemePreference, useTheme } from '../lib/theme';
import type { SavedPlace, UserSetup } from '../types/conditions';
import type { AppView, UserProfile } from '../types/profile';

interface ProfileViewProps {
  profile: UserProfile;
  accountSetup: UserSetup | null;
  savedPlaces: SavedPlace[];
  isSoloMode: boolean;
  memberCount: number;
  onOpenHousehold: () => void;
  onOpenPlaces: () => void;
  onOpenProfileDrawer: () => void;
  onNavigateView: (view: AppView) => void;
  onClearLocalData: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  hint: string;
  icon: typeof Moon;
}> = [
  { value: 'dark', label: 'Dark', hint: 'Midnight', icon: Moon },
  { value: 'black', label: 'Black', hint: 'AMOLED', icon: Sparkles },
  { value: 'light', label: 'Light', hint: 'Daylight', icon: Sun },
  { value: 'system', label: 'System', hint: 'Auto', icon: Monitor },
];

/**
 * Profile route (`/profile`) with 8/4 desktop split:
 * Left: Account & Cloud Sync, Appearance switcher, Location & Display Preferences,
 * Data export / clear cache / Privacy & Terms links.
 * Right: Sticky Household Shortcut Card ("Looking for family & gear?").
 */
export function ProfileView({
  profile,
  accountSetup,
  savedPlaces,
  isSoloMode,
  memberCount,
  onOpenHousehold,
  onOpenPlaces,
  onOpenProfileDrawer,
  onNavigateView,
  onClearLocalData,
}: ProfileViewProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    contactEmail,
    userDisplayName,
    userPhotoUrl,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const {
    gpsAutoRefresh,
    tempUnit,
    airScale,
    setGpsAutoRefresh,
    setTempUnit,
    setAirScale,
  } = useDisplayPreferences();

  const [exportedFeedback, setExportedFeedback] = useState<boolean>(false);
  const [confirmClearStep, setConfirmClearStep] = useState<boolean>(false);
  const [clearedNotice, setClearedNotice] = useState<string>('');

  const resolvedName =
    userDisplayName ??
    (profile.displayName.trim() !== '' ? profile.displayName.trim() : 'Guest');
  const avatarInitial = resolvedName.charAt(0).toUpperCase();

  const defaultPlace = useMemo(
    () => savedPlaces.find((p) => p.is_default) ?? savedPlaces[0] ?? null,
    [savedPlaces],
  );

  const activeHouseholdTags = useMemo(() => {
    const tags: string[] = [];
    if (memberCount > 0) {
      tags.push(`${memberCount} ${memberCount === 1 ? 'member' : 'members'}`);
    } else {
      tags.push('Solo mode');
    }
    const members = accountSetup?.members ?? [];
    const hasSensitive = members.some(
      (m) =>
        m.age_group === 'child' ||
        m.age_group === 'infant' ||
        m.age_group === 'senior' ||
        m.conditions.some((c) => c !== 'none'),
    );
    if (hasSensitive) {
      tags.push('Sensitive lung / age guard');
    }
    if (
      accountSetup?.home_gear.indoor_devices.includes('hepa_purifier') ||
      profile.hasAirPurifier
    ) {
      tags.push('HEPA Purifier');
    }
    if (accountSetup?.home_gear.personal_gear.includes('n95_ffp2_mask')) {
      tags.push('N95 Masks');
    }
    if ((accountSetup?.lifestyle.pets ?? []).length > 0) {
      tags.push('Pets at home');
    }
    return tags;
  }, [accountSetup, memberCount, profile.hasAirPurifier]);

  const handleExportProfileJson = (): void => {
    const payload = {
      exported_at: new Date().toISOString(),
      profile,
      account_setup: accountSetup,
      saved_places: savedPlaces,
      display_preferences: {
        theme,
        gps_auto_refresh: gpsAutoRefresh,
        temperature_unit: tempUnit,
        primary_air_scale: airScale,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'vayusaathi-profile-export.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportedFeedback(true);
    window.setTimeout(() => setExportedFeedback(false), 2500);
  };

  const handleConfirmClearLocalData = (): void => {
    onClearLocalData();
    setConfirmClearStep(false);
    setClearedNotice('Local cache and preferences cleared.');
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <User aria-hidden="true" className="h-4 w-4 text-accent-text" />
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Profile &amp; appearance
          </h1>
        </div>
        <p className="text-sm text-ink-muted">
          Manage your account sync, theme, display units, and local data.
        </p>
      </header>

      {/* Main 8 / 4 Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column */}
        <div className="space-y-6 lg:col-span-8">
          {/* Card 1: Account & Cloud Sync */}
          <section
            aria-labelledby="profile-identity-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3.5">
                {isAuthenticated && userPhotoUrl !== null ? (
                  <img
                    src={userPhotoUrl}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-accent/40"
                  />
                ) : avatarInitial !== '' ? (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent font-display text-lg font-bold text-accent-ink">
                    {avatarInitial}
                  </span>
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-elevated text-ink">
                    <User aria-hidden="true" className="h-5 w-5" />
                  </span>
                )}
                <div className="min-w-0">
                  <h2
                    id="profile-identity-heading"
                    className="truncate font-display text-base font-bold text-ink"
                  >
                    {resolvedName}
                  </h2>
                  <p className="truncate text-xs text-ink-muted">
                    {profile.homeCity.trim() !== ''
                      ? `Home city: ${profile.homeCity}`
                      : 'No home city set'}
                    {contactEmail ? ` · ${contactEmail}` : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenProfileDrawer}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <SlidersHorizontal
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-accent-text"
                />
                <span>Profile &amp; preferences</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-elevated/60 p-4">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-ink">
                  {isAuthenticated
                    ? 'Cloud sync active'
                    : 'Guest mode (saved on this device)'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isAuthenticated
                    ? 'Your saved places, household members, and Day Plan routines sync across devices.'
                    : 'Your current places & routines migrate automatically when you sign in.'}
                </p>
              </div>

              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20"
                >
                  <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isAuthEnabled}
                  title={
                    isAuthEnabled
                      ? 'Sign in with Google'
                      : 'Google Sign-In is disabled on this local build'
                  }
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Sign in with Google →</span>
                </button>
              )}
            </div>
          </section>

          {/* Card 2: Appearance / Theme Switcher */}
          <section
            aria-labelledby="appearance-heading"
            className="rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex items-center gap-2">
              <Palette aria-hidden="true" className="h-4 w-4 text-accent-text" />
              <h2
                id="appearance-heading"
                className="font-display text-base font-bold text-ink"
              >
                Appearance
              </h2>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Choose Dark, Black (AMOLED), Light, or System. Saved automatically
              on this device.
            </p>

            <div
              role="radiogroup"
              aria-label="Appearance theme"
              className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
            >
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`theme-option-${option.value}`}
                    onClick={() => setTheme(option.value)}
                    className={`flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                      active
                        ? 'border-accent bg-accent/15 text-ink'
                        : 'border-line bg-elevated/60 text-ink-muted hover:border-ink-muted/40 hover:text-ink'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <Icon
                        aria-hidden="true"
                        className={`h-4 w-4 ${active ? 'text-accent-text' : 'text-ink-muted'}`}
                      />
                      {active && (
                        <span className="h-2 w-2 rounded-full bg-accent" />
                      )}
                    </div>
                    <span className="mt-1 text-sm font-semibold text-ink">
                      {option.label}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      {option.value === 'system'
                        ? `Auto (${resolvedTheme})`
                        : option.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Card 3: Location & Display Preferences */}
          <section
            aria-labelledby="location-display-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex items-center gap-2">
              <MapPin aria-hidden="true" className="h-4 w-4 text-accent-text" />
              <h2
                id="location-display-heading"
                className="font-display text-base font-bold text-ink"
              >
                Location &amp; display preferences
              </h2>
            </div>

            <div className="divide-y divide-line rounded-2xl border border-line bg-elevated/40">
              {/* Live GPS Auto-Refresh */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Live GPS auto-refresh
                  </p>
                  <p className="text-xs text-ink-muted">
                    Automatically update air quality when you travel over 2 km.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gpsAutoRefresh}
                  data-testid="pref-gps-autorefresh"
                  onClick={() => setGpsAutoRefresh(!gpsAutoRefresh)}
                  className={`inline-flex min-w-[76px] items-center justify-center rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    gpsAutoRefresh
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                      : 'border-line bg-card text-ink-muted'
                  }`}
                >
                  {gpsAutoRefresh ? 'On' : 'Off'}
                </button>
              </div>

              {/* Offline Fallback Place */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Offline fallback place
                  </p>
                  <p className="text-xs text-ink-muted">
                    {defaultPlace !== null
                      ? `Default: ${defaultPlace.label} (${defaultPlace.city})`
                      : 'No default saved place yet'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenPlaces}
                  className="text-xs font-semibold text-accent-text hover:underline"
                >
                  Manage in Places →
                </button>
              </div>

              {/* Temperature Unit */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Temperature unit
                  </p>
                  <p className="text-xs text-ink-muted">
                    Used across Today weather summaries and forecast tooltips.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Temperature unit"
                  className="inline-flex rounded-xl border border-line bg-card p-0.5"
                >
                  {(['C', 'F'] as const).map((unit) => {
                    const active = tempUnit === unit;
                    return (
                      <button
                        key={unit}
                        type="button"
                        aria-pressed={active}
                        data-testid={`pref-temp-${unit.toLowerCase()}`}
                        onClick={() => setTempUnit(unit)}
                        className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                          active
                            ? 'bg-accent text-accent-ink'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        °{unit}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary Air Scale */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Primary air scale
                  </p>
                  <p className="text-xs text-ink-muted">
                    Choose Indian CPCB NAQI (0–500) or raw PM2.5 (µg/m³) first.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Primary air scale"
                  className="inline-flex rounded-xl border border-line bg-card p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={airScale === 'naqi'}
                    data-testid="pref-scale-naqi"
                    onClick={() => setAirScale('naqi')}
                    className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      airScale === 'naqi'
                        ? 'bg-accent text-accent-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    CPCB NAQI
                  </button>
                  <button
                    type="button"
                    aria-pressed={airScale === 'pm25'}
                    data-testid="pref-scale-pm25"
                    onClick={() => setAirScale('pm25')}
                    className={`min-h-[32px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      airScale === 'pm25'
                        ? 'bg-accent text-accent-ink'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    PM2.5
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Card 4: Data, Privacy & Support */}
          <section
            aria-labelledby="data-privacy-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
          >
            <div className="flex items-center gap-2">
              <Database
                aria-hidden="true"
                className="h-4 w-4 text-accent-text"
              />
              <h2
                id="data-privacy-heading"
                className="font-display text-base font-bold text-ink"
              >
                Data, privacy &amp; support
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="export-profile-json"
                onClick={handleExportProfileJson}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-accent/50"
              >
                {exportedFeedback ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Exported JSON ✓</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5 text-accent-text" />
                    <span>Export Profile JSON</span>
                  </>
                )}
              </button>

              {!confirmClearStep ? (
                <button
                  type="button"
                  data-testid="clear-local-data-btn"
                  onClick={() => setConfirmClearStep(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear local cache / data</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5">
                  <span className="text-xs font-medium text-rose-500">
                    Clear local settings?
                  </span>
                  <button
                    type="button"
                    data-testid="confirm-clear-local-data-btn"
                    onClick={handleConfirmClearLocalData}
                    className="rounded-lg bg-rose-500 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearStep(false)}
                    className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-ink"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {clearedNotice !== '' && (
              <p role="status" className="text-xs font-medium text-emerald-500">
                {clearedNotice}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-4 border-t border-line pt-3 text-xs text-ink-muted">
              <button
                type="button"
                onClick={() => onNavigateView('privacy')}
                className="inline-flex items-center gap-1 font-medium hover:text-accent-text"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Privacy Policy</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateView('terms')}
                className="inline-flex items-center gap-1 font-medium hover:text-accent-text"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Terms of Use</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateView('contact')}
                className="inline-flex items-center gap-1 font-medium hover:text-accent-text"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Contact &amp; Support</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right Sticky Column: Household Shortcut Card */}
        <aside className="lg:col-span-4">
          <section
            aria-labelledby="profile-household-shortcut-heading"
            className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6 lg:sticky lg:top-24"
          >
            <div className="flex items-center gap-2">
              <Users aria-hidden="true" className="h-4 w-4 text-accent-text" />
              <h2
                id="profile-household-shortcut-heading"
                className="font-display text-base font-bold text-ink"
              >
                Looking for family &amp; gear?
              </h2>
            </div>

            <p className="text-xs leading-relaxed text-ink-muted">
              {isSoloMode
                ? 'Personalize your air thresholds, add family members, or select purifiers and N95 masks.'
                : `Managing ${memberCount} household ${memberCount === 1 ? 'member' : 'members'}, home gear, and daily protection rules.`}
            </p>

            <div className="flex flex-wrap gap-1.5">
              {activeHouseholdTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent-text"
                >
                  {tag}
                </span>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenHousehold}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span>
                {isSoloMode
                  ? 'Open My Setup'
                  : 'Open Household Settings'}
              </span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
