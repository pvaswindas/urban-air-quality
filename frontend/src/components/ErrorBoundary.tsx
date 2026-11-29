import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Root React ErrorBoundary displaying a calm recovery screen instead of a blank page.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    void error;
    void info;
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoToToday = (): void => {
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/#today');
    } else {
      window.location.hash = '#today';
    }
    this.setState({ hasError: false });
    this.props.onGoHome?.();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
        <section
          role="alert"
          aria-labelledby="error-boundary-heading"
          className="w-full max-w-md rounded-3xl border border-white/10 bg-slate-900/80 p-6 text-center shadow-2xl backdrop-blur-xl sm:p-8"
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
            VayuSaathi
          </p>
          <h1
            id="error-boundary-heading"
            className="mt-2 text-xl font-bold text-white sm:text-2xl"
          >
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            An unexpected display issue interrupted this view. Reload the page
            or return to Today to continue.
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[44px] rounded-xl bg-teal-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Reload page
            </button>
            <button
              type="button"
              onClick={this.handleGoToToday}
              className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              Go to Today
            </button>
          </div>
        </section>
      </main>
    );
  }
}
