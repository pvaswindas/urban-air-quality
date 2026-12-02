import { CalendarClock, MapPin, Sun } from 'lucide-react';
import type { AppView } from '../types/profile';

interface BottomNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: AppView;
  label: string;
  icon: typeof Sun;
}> = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'plan', label: 'Day Plan', icon: CalendarClock },
  { id: 'places', label: 'Places', icon: MapPin },
];

/**
 * Fixed floating bottom pill navigation bar for mobile and tablet viewports (< lg).
 */
export function BottomNav({
  activeView,
  onSelectView,
}: BottomNavProps): JSX.Element {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto flex items-center gap-1 rounded-full border border-line bg-card/90 p-1.5 shadow-2xl backdrop-blur-xl"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectView(item.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active
                  ? 'bg-accent text-accent-ink shadow-sm'
                  : 'text-ink-muted hover:bg-elevated/70 hover:text-ink'
              }`}
            >
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
