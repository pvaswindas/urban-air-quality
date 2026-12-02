import {
  CalendarClock,
  ChevronDown,
  MapPin,
  Search,
  SlidersHorizontal,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import type { AppView, LocationTarget } from '../types/profile';

interface TopBarProps {
  activeView: AppView;
  displayName: string;
  activeTarget: LocationTarget | null;
  isSoloMode: boolean;
  isSearchPreview: boolean;
  isLocationSearchOpen: boolean;
  onSelectView: (view: AppView) => void;
  onOpenLocationSearch: () => void;
  onOpenLanding: () => void;
}

const CENTER_NAV_ITEMS: ReadonlyArray<{
  id: AppView;
  label: string;
  icon: typeof Sun;
}> = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'plan', label: 'Day Plan', icon: CalendarClock },
  { id: 'places', label: 'Places', icon: MapPin },
];

function getCityShortLabel(target: LocationTarget | null): string {
  if (target === null) {
    return 'Choose city';
  }
  if (target.kind === 'live') {
    const area = target.areaName?.trim() ?? '';
    if (area !== '' && area.toLowerCase() !== target.city.trim().toLowerCase()) {
      return `${area}, ${target.city}`;
    }
    return target.city;
  }
  if (target.kind === 'saved_place') {
    return target.place.city;
  }
  return target.city;
}

function getDesktopPillLabel(
  target: LocationTarget | null,
  isSearchPreview: boolean,
): string {
  if (target === null) {
    return 'Choose location';
  }
  if (target.kind === 'live') {
    return `Live · ${getCityShortLabel(target)}`;
  }
  if (target.kind === 'saved_place') {
    return `${target.place.label} · ${target.place.city}`;
  }
  if (isSearchPreview) {
    return `Preview · ${target.city}`;
  }
  return target.city;
}

function getStatusDotClass(
  target: LocationTarget | null,
  isSearchPreview: boolean,
): string {
  if (target?.kind === 'live') {
    return 'bg-emerald-500';
  }
  if (target?.kind === 'saved_place') {
    return 'bg-sky-500';
  }
  if (isSearchPreview) {
    return 'bg-amber-500';
  }
  return 'bg-accent';
}

/**
 * Unified sticky top navigation bar:
 * - Mobile (< lg): compact bar with `MY LOCATION · <City> ▾` on the left and circular Search + Household + Profile buttons on the right.
 * - Desktop (lg+): 3-zone bar (`h-16`, `max-w-6xl mx-auto`) with wordmark + location pill + `/` search trigger, segmented pill nav, and Household + Profile controls.
 */
export function TopBar({
  activeView,
  displayName,
  activeTarget,
  isSoloMode,
  isSearchPreview,
  isLocationSearchOpen,
  onSelectView,
  onOpenLocationSearch,
  onOpenLanding,
}: TopBarProps): JSX.Element {
  const { isAuthenticated, userDisplayName, userPhotoUrl } = useAuth();

  const avatarInitial = (userDisplayName ?? displayName).trim().charAt(0);
  const mobileCityLabel = getCityShortLabel(activeTarget);
  const desktopPillLabel = getDesktopPillLabel(activeTarget, isSearchPreview);
  const statusDotClass = getStatusDotClass(activeTarget, isSearchPreview);
  const householdLabel = isSoloMode ? 'My Setup' : 'Household';
  const HouseholdIcon = isSoloMode ? SlidersHorizontal : Users;

  const renderAvatar = (sizeClass: string): JSX.Element => {
    if (isAuthenticated && userPhotoUrl !== null) {
      return (
        <img
          src={userPhotoUrl}
          alt=""
          className={`${sizeClass} rounded-full object-cover`}
        />
      );
    }
    if (avatarInitial !== '') {
      return (
        <span
          className={`flex ${sizeClass} items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-ink`}
        >
          {avatarInitial.toUpperCase()}
        </span>
      );
    }
    return <User aria-hidden="true" className="h-4 w-4" />;
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-xl">
      <div className="mx-auto max-w-6xl px-3.5 sm:px-6">
        {/* Mobile & Tablet (< lg) */}
        <div className="flex h-14 items-center justify-between gap-2 lg:hidden">
          <button
            type="button"
            data-testid="mobile-location-pill"
            aria-haspopup="dialog"
            aria-expanded={isLocationSearchOpen}
            onClick={onOpenLocationSearch}
            className="inline-flex min-h-[40px] min-w-0 max-w-[65%] items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-left text-xs transition hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
            />
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-accent-text">
              {isSearchPreview
                ? 'PREVIEW'
                : activeTarget?.kind === 'saved_place'
                  ? activeTarget.place.label.toUpperCase()
                  : 'MY LOCATION'}
            </span>
            <span aria-hidden="true" className="shrink-0 text-ink-muted">
              ·
            </span>
            <span className="truncate font-semibold text-ink">
              {mobileCityLabel}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-ink-muted"
            />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="mobile-search-btn"
              onClick={onOpenLocationSearch}
              aria-label="Search location"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-card text-ink-muted transition hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Search aria-hidden="true" className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="mobile-household-btn"
              onClick={() => onSelectView('household')}
              aria-label={householdLabel}
              aria-current={activeView === 'household' ? 'page' : undefined}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                activeView === 'household'
                  ? 'border-accent bg-accent text-accent-ink'
                  : 'border-line bg-card text-ink-muted hover:bg-elevated hover:text-ink'
              }`}
            >
              <HouseholdIcon aria-hidden="true" className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="mobile-profile-btn"
              onClick={() => onSelectView('profile')}
              aria-label="Profile & appearance"
              aria-current={activeView === 'profile' ? 'page' : undefined}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                activeView === 'profile'
                  ? 'border-accent ring-2 ring-accent/40'
                  : 'border-line bg-card text-ink hover:bg-elevated'
              }`}
            >
              {renderAvatar('h-7 w-7')}
            </button>
          </div>
        </div>

        {/* Desktop (lg+) */}
        <div className="hidden h-16 items-center justify-between gap-4 lg:flex">
          {/* Left: Wordmark + Live Location Pill + Search Trigger */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenLanding}
              aria-label="VayuSaathi overview"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl px-1.5 py-1 text-left transition hover:bg-elevated/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-xs font-extrabold text-accent-ink shadow-sm"
              >
                VS
              </span>
              <span className="font-display text-base font-bold tracking-tight text-ink">
                VayuSaathi
              </span>
            </button>

            <button
              type="button"
              data-testid="desktop-location-pill"
              aria-haspopup="dialog"
              aria-expanded={isLocationSearchOpen}
              onClick={onOpenLocationSearch}
              className="inline-flex min-h-[36px] max-w-[200px] items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
              />
              <span className="truncate">{desktopPillLabel}</span>
              <ChevronDown
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-ink-muted"
              />
            </button>

            <button
              type="button"
              data-testid="location-search-trigger"
              aria-haspopup="dialog"
              aria-expanded={isLocationSearchOpen}
              aria-label="Search city or switch location"
              onClick={onOpenLocationSearch}
              className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-line bg-elevated/70 px-3 py-1.5 text-xs text-ink-muted transition hover:bg-elevated hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">Search city...</span>
              <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
                /
              </kbd>
            </button>
          </div>

          {/* Center: Translucent Segmented Pill Nav */}
          <nav
            aria-label="Primary navigation"
            className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-elevated/70 p-1 backdrop-blur-md"
          >
            {CENTER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectView(item.id)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                    active
                      ? 'bg-accent text-accent-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Household Pill + Circular Profile Avatar */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="topbar-household-btn"
              onClick={() => onSelectView('household')}
              aria-current={activeView === 'household' ? 'page' : undefined}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                activeView === 'household'
                  ? 'border-accent bg-accent text-accent-ink shadow-sm'
                  : 'border-line bg-card text-ink hover:bg-elevated'
              }`}
            >
              <HouseholdIcon aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{householdLabel}</span>
            </button>

            <button
              type="button"
              data-testid="topbar-profile-btn"
              onClick={() => onSelectView('profile')}
              aria-label="Profile & appearance"
              aria-current={activeView === 'profile' ? 'page' : undefined}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                activeView === 'profile'
                  ? 'border-accent ring-2 ring-accent/40'
                  : 'border-line bg-card text-ink hover:bg-elevated'
              }`}
            >
              {renderAvatar('h-7 w-7')}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
