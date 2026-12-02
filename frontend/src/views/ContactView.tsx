import { Check, Copy, ExternalLink, Mail } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../lib/auth';

interface ContactViewProps {
  onGoToToday: () => void;
}

const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GITHUB_ISSUES_URL =
  'https://github.com/pvaswindas/urban-air-quality/issues';

/**
 * Contact view resolving support email from runtime backend config (/api/v1/auth/config),
 * with a clean GitHub Issues fallback when no support email is configured.
 */
export function ContactView({ onGoToToday }: ContactViewProps): JSX.Element {
  const { contactEmail: runtimeEmail } = useAuth();
  const [copied, setCopied] = useState<boolean>(false);

  const trimmedRuntime = runtimeEmail.trim();
  const contactEmail = SAFE_EMAIL_RE.test(trimmedRuntime) ? trimmedRuntime : '';

  const handleCopyEmail = async (): Promise<void> => {
    if (contactEmail === '') {
      return;
    }
    try {
      await navigator.clipboard.writeText(contactEmail);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-labelledby="contact-heading"
      className="surface-card space-y-5 rounded-3xl border border-line bg-card p-5 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent-text">
            Contact
          </p>
          <h1
            id="contact-heading"
            className="mt-1 font-display text-xl font-bold text-ink sm:text-2xl"
          >
            Get in touch
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToToday}
          className="min-h-[40px] rounded-xl border border-line bg-elevated px-4 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Back to Today
        </button>
      </div>

      <p className="text-sm leading-relaxed text-ink-muted">
        Have feedback on local air-quality guidance, spot a sensor issue, or
        have a privacy question about your VayuSaathi setup?
      </p>

      {contactEmail !== '' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/35 bg-accent/[0.08] p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent-text">
              <Mail aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink-muted">
                Support email
              </p>
              <p className="truncate text-sm font-semibold text-ink">
                {contactEmail}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`mailto:${contactEmail}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Mail aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Email support</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyEmail()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Copy email</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-elevated/60 p-4 text-sm text-ink-muted">
          <div className="space-y-1">
            <p className="font-semibold text-ink">
              Report an issue or send feedback
            </p>
            <p className="text-xs leading-relaxed text-ink-muted">
              Reach the maintainers directly on the VayuSaathi GitHub issue
              tracker for bug reports, sensor mismatches, or general questions.
            </p>
          </div>
          <a
            href={GITHUB_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span>Open GitHub Issues</span>
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
    </section>
  );
}
