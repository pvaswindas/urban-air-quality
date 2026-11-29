import {
  CalendarClock,
  LogIn,
  LogOut,
  MapPin,
  SlidersHorizontal,
  Sun,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import type { LocationTarget } from '../types/profile';

export type AppView =
  | 'today'
  | 'plan'
  | 'places'
  | 'household'
  | 'privacy'
  | 'terms'
  | 'contact'
  | 'not_found';

interface DesktopNavProps {
  activeView: AppView;
  isSoloMode: boolean;
  activeTarget: LocationTarget | null;
  onSelectView: (view: AppView) => void;
  onOpenLanding: () => void;
  onOpenProfile: () => void;
}

function getActiveLocationShort(target: LocationTarget | null): string {
  if (target === null) {
    return 'No location set';
  }
  if (target.kind === 'saved_place') {
    return `${target.place.label} · ${target.place.city}`;
  }
  if (target.kind === 'live') {
    return target.areaName !== null
      ? `${target.areaName}, ${target.city}`
      : target.city;
  }
  return target.label;
}

/**
 * Slim persistent left navigation rail for desktop viewports (>= md).
 */
export function DesktopNav({
  activeView,
  isSoloMode,
  activeTarget,
  onSelectView,
  onOpenLanding,
  onOpenProfile,
}: DesktopNavProps): JSX.Element {
  const {
    isAuthEnabled,
    isAuthenticated,
    userDisplayName,
    userPhotoUrl,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const navItems: ReadonlyArray<{
    id: AppView;
    label: string;
    icon: typeof Sun;
  }> = [
    { id: 'today', label: 'Today', icon: Sun },
    { id: 'plan', label: 'Day Plan', icon: CalendarClock },
    { id: 'places', label: 'Places', icon: MapPin },
    {
      id: 'household',
      label: isSoloMode ? 'My Setup' : 'Household',
      icon: isSoloMode ? SlidersHorizontal : Users,
    },
  ];

  return (
    <aside className="hidden md:flex md:w-52 lg:w-60 md:shrink-0 md:flex-col md:border-r md:border-white/[0.08] md:bg-slate-950/75 md:backdrop-blur-xl">
      <div className="sticky top-0 flex h-screen flex-col justify-between p-4">
        <div className="space-y-6">
          <button
            type="button"
            onClick={onOpenLanding}
            aria-label="VayuSaathi overview"
            className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left transition hover:bg-white/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-emerald-500 text-sm font-bold text-slate-950 shadow-md shadow-teal-500/15"
            >
              VS
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-white">
                VayuSaathi
              </p>
              <p className="truncate text-[11px] text-slate-400">
                Air &amp; winter companion
              </p>
            </div>
          </button>

          <nav aria-label="Primary navigation" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectView(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                    active
                      ? 'border border-teal-400/30 bg-teal-400/15 text-teal-200'
                      : 'border border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <Icon
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-teal-300' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-white/[0.08] pt-4">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Active area
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-200">
              {getActiveLocationShort(activeTarget)}
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              <span className="truncate">Preferences</span>
              <span className="text-[10px] text-slate-400">
                {isAuthenticated ? 'Synced' : 'On device'}
              </span>
            </button>

            {isAuthEnabled && !isAuthenticated && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Sign in with Google</span>
              </button>
            )}

            {isAuthEnabled && isAuthenticated && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {userPhotoUrl !== null ? (
                    <img
                      src={userPhotoUrl}
                      alt=""
                      className="h-6 w-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-400 text-[11px] font-bold text-slate-950">
                      {(userDisplayName ?? 'U').charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate text-xs font-medium text-white">
                    {userDisplayName ?? 'Account'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-rose-300"
                >
                  <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <nav
            aria-label="Legal and contact links"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-1 text-[11px] text-slate-400"
          >
            {(
              [
                ['privacy', 'Privacy'],
                ['terms', 'Terms'],
                ['contact', 'Contact'],
              ] as const
            ).map(([viewKey, linkLabel]) => (
              <button
                key={viewKey}
                type="button"
                aria-current={activeView === viewKey ? 'page' : undefined}
                onClick={() => onSelectView(viewKey)}
                className={`transition hover:text-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                  activeView === viewKey ? 'font-semibold text-teal-300' : ''
                }`}
              >
                {linkLabel}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </aside>
  );
}
