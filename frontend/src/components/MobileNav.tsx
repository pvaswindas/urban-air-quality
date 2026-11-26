export type MobileTabKey = 'today' | 'places' | 'household' | 'profile';

interface MobileNavProps {
  activeTab: MobileTabKey;
  onSelectToday: () => void;
  onOpenPlaces: () => void;
  onOpenHousehold: () => void;
  onOpenProfile: () => void;
}

/**
 * Fixed translucent bottom tab bar for mobile viewports (< md).
 */
export function MobileNav({
  activeTab,
  onSelectToday,
  onOpenPlaces,
  onOpenHousehold,
  onOpenProfile,
}: MobileNavProps): JSX.Element {
  const itemClass = (key: MobileTabKey): string =>
    `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
      activeTab === key ? 'text-teal-300' : 'text-slate-400 hover:text-slate-200'
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-slate-950/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch">
        <button
          type="button"
          onClick={onSelectToday}
          className={itemClass('today')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className="h-5 w-5"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
          </svg>
          <span>Today</span>
        </button>

        <button
          type="button"
          onClick={onOpenPlaces}
          className={itemClass('places')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className="h-5 w-5"
          >
            <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
            <circle cx="12" cy="11" r="2" />
          </svg>
          <span>Places</span>
        </button>

        <button
          type="button"
          onClick={onOpenHousehold}
          className={itemClass('household')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className="h-5 w-5"
          >
            <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
          </svg>
          <span>Household</span>
        </button>

        <button
          type="button"
          onClick={onOpenProfile}
          className={itemClass('profile')}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className="h-5 w-5"
          >
            <circle cx="12" cy="8" r="4" />
            <path d="M5 20a7 7 0 0 1 14 0" />
          </svg>
          <span>Profile</span>
        </button>
      </div>
    </nav>
  );
}
