import {
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { searchLocations } from '../lib/api';
import type { LocationCandidate } from '../types/conditions';

export interface LocationAutocompleteProps {
  id: string;
  label?: string;
  labelClassName?: string;
  placeholder?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  onSelect: (candidate: LocationCandidate) => void;
  clearOnSelect?: boolean;
  disabled?: boolean;
  inputClassName?: string;
  autoFocus?: boolean;
}

/**
 * Formats secondary geographic context (area, state/region, country) for a candidate.
 */
export function formatCandidateContext(candidate: LocationCandidate): string {
  const parts: string[] = [];
  const nameLower = candidate.name.trim().toLowerCase();
  const adminLower = (candidate.admin1 ?? '').trim().toLowerCase();

  if (
    candidate.area_name !== null &&
    candidate.area_name.trim() !== '' &&
    candidate.area_name.trim().toLowerCase() !== nameLower &&
    candidate.area_name.trim().toLowerCase() !== adminLower
  ) {
    parts.push(candidate.area_name.trim());
  }
  if (candidate.admin1 !== null && candidate.admin1.trim() !== '') {
    parts.push(candidate.admin1.trim());
  }
  if (candidate.country.trim() !== '' && candidate.country !== 'Unknown') {
    parts.push(candidate.country.trim());
  }
  return parts.join(', ');
}

/**
 * Formats a concise primary display label (e.g. "Pune, Maharashtra") for a candidate.
 */
export function formatCandidateLabel(candidate: LocationCandidate): string {
  if (candidate.admin1 !== null && candidate.admin1.trim() !== '') {
    return `${candidate.name}, ${candidate.admin1.trim()}`;
  }
  if (candidate.country.trim() !== '' && candidate.country !== 'Unknown') {
    return `${candidate.name}, ${candidate.country.trim()}`;
  }
  return candidate.name;
}

/**
 * Reusable debounced live location autocomplete backed by GET /api/v1/locations/search.
 */
export function LocationAutocomplete({
  id,
  label,
  labelClassName = 'block text-xs font-medium text-slate-300',
  placeholder = 'Search city or neighborhood (e.g. Pune, Kochi)',
  value,
  onValueChange,
  onSelect,
  clearOnSelect = false,
  disabled = false,
  inputClassName,
  autoFocus = false,
}: LocationAutocompleteProps): JSX.Element {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressNextSearchRef = useRef<boolean>(false);

  const [internalValue, setInternalValue] = useState<string>('');
  const currentValue = value !== undefined ? value : internalValue;

  const [candidates, setCandidates] = useState<LocationCandidate[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const setText = (next: string): void => {
    if (value === undefined) {
      setInternalValue(next);
    }
    onValueChange?.(next);
  };

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent): void => {
      if (
        containerRef.current !== null &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  useEffect(() => {
    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      return;
    }

    const trimmed = currentValue.trim();
    if (trimmed.length < 2) {
      setCandidates([]);
      setIsSearching(false);
      setHasSearched(false);
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSearching(true);
      void searchLocations(trimmed, 6, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setCandidates(results);
            setHasSearched(true);
            setIsOpen(true);
            setActiveIndex(results.length > 0 ? 0 : -1);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setCandidates([]);
            setHasSearched(true);
            setIsOpen(false);
            setActiveIndex(-1);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearching(false);
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [currentValue]);

  const selectCandidate = (candidate: LocationCandidate): void => {
    suppressNextSearchRef.current = true;
    setIsOpen(false);
    setActiveIndex(-1);
    setCandidates([]);
    setHasSearched(false);
    setText(clearOnSelect ? '' : formatCandidateLabel(candidate));
    onSelect(candidate);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      if (candidates.length === 0) {
        return;
      }
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev + 1) % candidates.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      if (candidates.length === 0) {
        return;
      }
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) =>
        prev <= 0 ? candidates.length - 1 : prev - 1,
      );
      return;
    }

    if (event.key === 'Enter' && isOpen && activeIndex >= 0) {
      const chosen = candidates[activeIndex];
      if (chosen !== undefined) {
        event.preventDefault();
        selectCandidate(chosen);
      }
    }
  };

  const trimmedQuery = currentValue.trim();
  const showEmpty =
    isOpen &&
    trimmedQuery.length >= 2 &&
    !isSearching &&
    hasSearched &&
    candidates.length === 0;

  return (
    <div ref={containerRef} className="relative w-full">
      {label !== undefined && (
        <label htmlFor={id} className={labelClassName}>
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && activeIndex >= 0
              ? `${listboxId}-option-${activeIndex}`
              : undefined
          }
          value={currentValue}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => {
            if (candidates.length > 0 || showEmpty) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          autoFocus={autoFocus}
          className={
            inputClassName ??
            'min-h-[44px] w-full rounded-xl border border-white/15 bg-slate-950/80 px-3.5 py-2.5 pr-9 text-sm text-white placeholder:text-slate-400 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/20 disabled:opacity-50'
          }
        />
        {isSearching && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center"
          >
            <svg
              className="h-4 w-4 animate-spin text-teal-400"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="3"
              />
              <path
                className="opacity-85"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
              />
            </svg>
          </span>
        )}
      </div>

      {isOpen && candidates.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-40 mt-1.5 max-h-60 w-full overflow-y-auto rounded-xl border border-white/15 bg-slate-900/95 p-1 shadow-2xl backdrop-blur-xl"
        >
          {candidates.map((cand, index) => {
            const context = formatCandidateContext(cand);
            const active = index === activeIndex;
            return (
              <li
                key={`${cand.name}-${cand.lat}-${cand.lon}`}
                id={`${listboxId}-option-${index}`}
                role="option"
                aria-selected={active}
              >
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectCandidate(cand)}
                  className={`flex min-h-[44px] w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                    active
                      ? 'bg-teal-400/20 text-white'
                      : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <span className="font-semibold text-white">{cand.name}</span>
                  {context !== '' && (
                    <span className="text-xs text-slate-400">{context}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {showEmpty && (
        <div
          id={listboxId}
          role="status"
          className="absolute z-40 mt-1.5 w-full rounded-xl border border-white/15 bg-slate-900/95 px-3.5 py-3 text-xs text-slate-400 shadow-2xl backdrop-blur-xl"
        >
          No matching places found. Try a nearby city or check the spelling.
        </div>
      )}
    </div>
  );
}
