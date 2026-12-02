import type { ReactNode } from 'react';
import { BookmarkPlus, Compass, Crosshair, Sparkles } from 'lucide-react';
import type { AppView, LocationTarget } from '../types/profile';
import { BottomNav } from './BottomNav';
import { TopBar } from './TopBar';

interface AppShellProps {
  activeView: AppView;
  displayName: string;
  activeTarget: LocationTarget | null;
  isSoloMode: boolean;
  isLoading: boolean;
  isSearchPreview: boolean;
  isSavingPreviewPlace?: boolean;
  isLocationSearchOpen: boolean;
  showAssistantFab: boolean;
  onSelectView: (view: AppView) => void;
  onOpenLocationSearch: () => void;
  onOpenLanding: () => void;
  onSavePreviewPlace: () => void;
  onReturnToLiveGps: () => void;
  onOpenAssistant: () => void;
  children: ReactNode;
}

/**
 * Unified responsive VayuSaathi application shell:
 * - Semantic 3-theme surface/card/ink tokens
 * - Sticky TopBar (desktop 3-zone + mobile compact bar)
 * - Slim search-preview banner at the top of `<main>` when exploring a searched city
 * - Floating mobile BottomNav + bottom-right AI Assistant FAB
 */
export function AppShell({
  activeView,
  displayName,
  activeTarget,
  isSoloMode,
  isLoading,
  isSearchPreview,
  isSavingPreviewPlace = false,
  isLocationSearchOpen,
  showAssistantFab,
  onSelectView,
  onOpenLocationSearch,
  onOpenLanding,
  onSavePreviewPlace,
  onReturnToLiveGps,
  onOpenAssistant,
  children,
}: AppShellProps): JSX.Element {
  const previewCityName =
    activeTarget?.kind === 'explore' ? activeTarget.city : null;

  return (
    <div className="flex min-h-screen flex-col bg-surface text-ink">
      <TopBar
        activeView={activeView}
        displayName={displayName}
        activeTarget={activeTarget}
        isSoloMode={isSoloMode}
        isSearchPreview={isSearchPreview}
        isLocationSearchOpen={isLocationSearchOpen}
        onSelectView={onSelectView}
        onOpenLocationSearch={onOpenLocationSearch}
        onOpenLanding={onOpenLanding}
      />

      {isLoading && (
        <div
          aria-label="Loading updated air quality and routine"
          className="h-1 w-full overflow-hidden bg-elevated"
        >
          <div className="skeleton-shimmer h-full w-full bg-accent/60" />
        </div>
      )}

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 space-y-4 px-4 pt-3 pb-28 sm:space-y-6 sm:px-6 sm:pt-6 lg:pb-12">
        {isSearchPreview && previewCityName !== null && (
          <div
            role="status"
            data-testid="search-preview-banner"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card px-4 py-2.5 text-xs shadow-sm"
          >
            <div className="flex min-w-0 items-center gap-2 text-ink">
              <Compass
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-accent-text"
              />
              <span className="truncate">
                Viewing <strong className="font-semibold">{previewCityName}</strong>{' '}
                <span className="text-ink-muted">(Search preview)</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isSavingPreviewPlace}
                onClick={onSavePreviewPlace}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1 text-xs font-semibold text-ink transition hover:border-accent/50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <BookmarkPlus
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-accent-text"
                />
                <span>
                  {isSavingPreviewPlace ? 'Saving...' : '+ Save Place'}
                </span>
              </button>

              <button
                type="button"
                onClick={onReturnToLiveGps}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-ink transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Crosshair aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Return to Live GPS</span>
              </button>
            </div>
          </div>
        )}

        {children}
      </main>

      <footer className="border-t border-line bg-surface/80 pb-24 lg:pb-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs leading-relaxed text-ink-muted">
            <strong className="font-semibold text-ink">
              Not medical advice:
            </strong>{' '}
            VayuSaathi provides environmental and general wellness guidance only.
            Consult a qualified doctor for active breathing symptoms, pregnancy,
            young children, or chronic lung or heart conditions.
          </p>
          <nav
            aria-label="Footer links"
            className="flex shrink-0 items-center gap-4 text-xs text-ink-muted"
          >
            <button
              type="button"
              onClick={onOpenLanding}
              aria-label="VayuSaathi overview"
              className="transition hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => onSelectView('privacy')}
              className="transition hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onSelectView('terms')}
              className="transition hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => onSelectView('contact')}
              className="transition hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              Contact
            </button>
          </nav>
        </div>
      </footer>

      <BottomNav activeView={activeView} onSelectView={onSelectView} />

      {showAssistantFab && (
        <button
          type="button"
          data-testid="assistant-fab"
          aria-label="Ask VayuSaathi"
          onClick={onOpenAssistant}
          className="fixed bottom-24 right-5 z-40 inline-flex h-14 w-14 items-center justify-center gap-2 rounded-full bg-accent text-sm font-bold text-accent-ink shadow-xl shadow-black/30 transition hover:scale-[1.03] hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:bottom-6 lg:right-6 lg:h-auto lg:w-auto lg:px-5 lg:py-3"
        >
          <Sparkles aria-hidden="true" className="h-5 w-5 shrink-0 lg:h-4 lg:w-4" />
          <span className="hidden lg:inline">Ask VayuSaathi</span>
        </button>
      )}
    </div>
  );
}
