import {
  ArrowRight,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { type ThemePreference, useTheme } from '../lib/theme';
import type { UserProfile } from '../types/profile';

interface ProfileViewProps {
  profile: UserProfile;
  isSoloMode: boolean;
  memberCount: number;
  onOpenHousehold: () => void;
  onOpenProfileDrawer: () => void;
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
 * Profile route (`/profile`) with Appearance / Theme segmented switcher
 * (`Dark` · `Black` · `Light` · `System`), account sync status, and Household shortcut.
 */
export function ProfileView({
  profile,
  isSoloMode,
  memberCount,
  onOpenHousehold,
  onOpenProfileDrawer,
}: ProfileViewProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    userDisplayName,
    userPhotoUrl,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const resolvedName =
    userDisplayName ??
    (profile.displayName.trim() !== '' ? profile.displayName.trim() : 'Guest');
  const avatarInitial = resolvedName.charAt(0).toUpperCase();

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <User aria-hidden="true" className="h-4 w-4 text-accent-text" />
          <h1 className="font-display text-xl font-bold tracking-tight text-ink">
            Profile &amp; appearance
          </h1>
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">
          Manage how VayuSaathi looks, your account sync status, and household setup
        </p>
      </div>

      {/* Identity & Preferences Header */}
      <section
        aria-labelledby="profile-identity-heading"
        className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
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
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenProfileDrawer}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5 text-accent-text" />
            <span>Profile &amp; preferences</span>
          </button>
        </div>
      </section>

      {/* Appearance / Theme Switcher */}
      <section
        aria-labelledby="appearance-heading"
        className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
      >
        <div className="flex items-center gap-2">
          <Palette aria-hidden="true" className="h-4 w-4 text-accent-text" />
          <h2
            id="appearance-heading"
            className="font-display text-base font-semibold text-ink"
          >
            Appearance
          </h2>
        </div>
        <p className="mt-1 text-xs text-ink-muted">
          Choose a theme across VayuSaathi. Your selection saves automatically on
          this device.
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
                className={`flex min-h-[68px] flex-col items-start justify-between rounded-2xl border px-3.5 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                  active
                    ? 'border-accent bg-accent text-accent-ink shadow-sm'
                    : 'border-line bg-elevated/60 text-ink hover:border-accent/40 hover:bg-elevated'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <Icon
                    aria-hidden="true"
                    className={`h-4 w-4 ${active ? 'text-accent-ink' : 'text-accent-text'}`}
                  />
                  <span
                    className={`text-[10px] font-semibold uppercase tracking-wider ${
                      active ? 'text-accent-ink/80' : 'text-ink-muted'
                    }`}
                  >
                    {option.hint}
                  </span>
                </div>
                <span className="mt-2 font-display text-sm font-bold">
                  {option.label}
                </span>
              </button>
            );
          })}
        </div>

        {theme === 'system' && (
          <p className="mt-3 text-xs text-ink-muted">
            Matching your device setting: currently{' '}
            <strong className="font-semibold text-ink">{resolvedTheme}</strong>.
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Account & Sync Status */}
        <section
          aria-labelledby="profile-sync-heading"
          className="surface-card flex flex-col justify-between gap-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
        >
          <div>
            <h2
              id="profile-sync-heading"
              className="font-display text-base font-semibold text-ink"
            >
              Account sync
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {isAuthenticated
                ? `Signed in as ${userDisplayName ?? 'Google user'}. Your saved places, household setup, and 7-day check-ins sync across devices.`
                : 'Using guest mode. Your preferences, saved places, and 7-day check-ins are stored on this device.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                isAuthenticated
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                  : 'border-line bg-elevated text-ink-muted'
              }`}
            >
              {isAuthenticated ? 'Cloud synced' : 'On-device guest'}
            </span>

            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Sign in with Google</span>
              </button>
            )}

            {isAuthEnabled && isAuthenticated && (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/35 px-3.5 py-2 text-xs font-semibold text-rose-500 transition hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </section>

        {/* Household Shortcut */}
        <section
          aria-labelledby="profile-household-heading"
          className="surface-card flex flex-col justify-between gap-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
        >
          <div>
            <div className="flex items-center gap-2">
              {isSoloMode ? (
                <SlidersHorizontal
                  aria-hidden="true"
                  className="h-4 w-4 text-accent-text"
                />
              ) : (
                <Users aria-hidden="true" className="h-4 w-4 text-accent-text" />
              )}
              <h2
                id="profile-household-heading"
                className="font-display text-base font-semibold text-ink"
              >
                {isSoloMode ? 'My Setup' : 'Household'}
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {isSoloMode
                ? 'Configured for solo planning. Add family members, indoor gear, and daily routines anytime.'
                : `Tracking ${memberCount} household ${memberCount === 1 ? 'member' : 'members'}, shared home gear, and 7-day exposure check-ins.`}
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={onOpenHousehold}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span>{isSoloMode ? 'Open My Setup' : 'Open Household'}</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-accent-text" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
