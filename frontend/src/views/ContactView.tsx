import { Copy, Check, Mail } from 'lucide-react';
import { useState } from 'react';

interface ContactViewProps {
  onGoToToday: () => void;
}

const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Env-driven Contact view reading VITE_CONTACT_EMAIL without hardcoded addresses.
 */
export function ContactView({ onGoToToday }: ContactViewProps): JSX.Element {
  const [copied, setCopied] = useState<boolean>(false);

  const rawEmail = (import.meta.env.VITE_CONTACT_EMAIL ?? '').trim();
  const contactEmail = SAFE_EMAIL_RE.test(rawEmail) ? rawEmail : '';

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
      className="surface-card space-y-5 rounded-3xl border border-white/[0.08] bg-slate-900/70 p-5 backdrop-blur-xl sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
            Contact
          </p>
          <h1
            id="contact-heading"
            className="mt-1 text-xl font-bold text-white sm:text-2xl"
          >
            Get in touch
          </h1>
        </div>
        <button
          type="button"
          onClick={onGoToToday}
          className="min-h-[40px] rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
        >
          Back to Today
        </button>
      </div>

      <p className="text-sm leading-relaxed text-slate-300">
        Have feedback on local air-quality guidance, spot a sensor issue, or
        have a privacy question about your VayuSaathi setup?
      </p>

      {contactEmail !== '' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-400/25 bg-teal-500/[0.07] p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-400/15 text-teal-300">
              <Mail aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-400">
                Support email
              </p>
              <p className="truncate text-sm font-semibold text-white">
                {contactEmail}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`mailto:${contactEmail}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              <Mail aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Email support</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyEmail()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-300" />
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
        <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-sm text-slate-300">
          Support email is not configured in this environment. Set{' '}
          <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-teal-200">
            VITE_CONTACT_EMAIL
          </code>{' '}
          when building the frontend to display a contact address here.
        </div>
      )}
    </section>
  );
}
