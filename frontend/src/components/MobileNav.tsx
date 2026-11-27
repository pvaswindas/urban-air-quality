import {
  CalendarClock,
  MapPin,
  SlidersHorizontal,
  Sun,
  Users,
} from 'lucide-react';
import type { AppView } from './DesktopNav';

interface MobileNavProps {
  activeView: AppView;
  isSoloMode: boolean;
  onSelectView: (view: AppView) => void;
}

/**
 * Fixed translucent 4-tab bottom navigation bar for mobile viewports (< md).
 */
export function MobileNav({
  activeView,
  isSoloMode,
  onSelectView,
}: MobileNavProps): JSX.Element {
  const items: ReadonlyArray<{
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
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-slate-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectView(item.id)}
              className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                active
                  ? 'text-teal-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon aria-hidden="true" className="h-5 w-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
