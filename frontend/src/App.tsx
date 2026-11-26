import { useCallback, useEffect, useState } from 'react';
import { fetchHealthStatus } from './lib/api';
import type { HealthStatus } from './types/health';

type ConnectionState = 'loading' | 'connected' | 'error';

/**
 * Root application component for VayuSaathi.
 *
 * Displays the service introduction, live backend health status with an
 * accessible live region, and a persistent non-medical-advice notice.
 */
export function App(): JSX.Element {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>('loading');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const loadHealth = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setConnectionState('loading');
    setErrorMessage('');
    try {
      const data = await fetchHealthStatus(signal);
      setHealth(data);
      setConnectionState('connected');
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to reach the backend service. Try refreshing in a moment.';
      setHealth(null);
      setErrorMessage(message);
      setConnectionState('error');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHealth(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadHealth]);

  const handleRefresh = (): void => {
    void loadHealth();
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-2xl px-4 py-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                VayuSaathi
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Urban air quality and winter health assistant for Indian cities
              </p>
            </div>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              Milestone 1
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:px-6">
        <section
          aria-labelledby="system-status-heading"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="system-status-heading"
              className="text-base font-semibold text-slate-900 sm:text-lg"
            >
              System status
            </h2>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={connectionState === 'loading'}
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {connectionState === 'loading' ? 'Checking...' : 'Refresh status'}
            </button>
          </div>

          <div aria-live="polite" className="mt-4">
            {connectionState === 'loading' && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full bg-amber-500"
                />
                <span>Checking backend service connection...</span>
              </div>
            )}

            {connectionState === 'connected' && health !== null && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-900">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full bg-emerald-600"
                  />
                  <span>
                    Backend connected ({health.status.toUpperCase()})
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs font-medium text-slate-500">
                      Service
                    </dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {health.service}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs font-medium text-slate-500">
                      Version
                    </dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {health.version}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs font-medium text-slate-500">
                      Environment
                    </dt>
                    <dd className="mt-0.5 font-mono text-slate-900">
                      {health.environment}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <dt className="text-xs font-medium text-slate-500">
                      Last checked (UTC)
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-xs text-slate-900">
                      {health.timestamp}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {connectionState === 'error' && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-900"
              >
                <p className="font-medium">Backend unavailable</p>
                <p className="mt-1 text-rose-800">{errorMessage}</p>
              </div>
            )}
          </div>
        </section>

        <section
          aria-labelledby="about-heading"
          className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
        >
          <h2
            id="about-heading"
            className="text-base font-semibold text-slate-900 sm:text-lg"
          >
            About this deployment
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            This deployment verifies the end-to-end connection between the
            React interface and the FastAPI service. Upcoming milestones add
            local Indian NAQI tracking, winter cold and carbon monoxide safety
            alerts, and tailored household action plans.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-2xl px-4 py-4 sm:px-6">
          <p className="text-xs leading-relaxed text-slate-600">
            <strong className="font-semibold text-slate-800">
              Not medical advice:
            </strong>{' '}
            VayuSaathi provides environmental and general wellness information
            only. Consult a qualified doctor if you experience breathing
            symptoms, or if your household includes pregnant individuals, young
            children, or people with chronic heart or lung conditions.
          </p>
        </div>
      </footer>
    </div>
  );
}
