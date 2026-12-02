import { useState } from 'react';
import { RELATIONSHIP_OPTIONS } from '../lib/profile';
import type { RelationshipType } from '../types/conditions';

interface RelationshipPickerProps {
  value: RelationshipType;
  onChange: (value: RelationshipType) => void;
  label?: string;
}

/**
 * Custom theme-aware selectable chip grid for picking a household member's relationship.
 */
export function RelationshipPicker({
  value,
  onChange,
  label = 'Relationship',
}: RelationshipPickerProps): JSX.Element {
  const [hoveredRel, setHoveredRel] = useState<RelationshipType | null>(null);
  const highlightPartner = value === 'partner' || hoveredRel === 'partner';

  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-ink-muted">{label}</span>
      <div
        role="group"
        aria-label={label}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
      >
        {RELATIONSHIP_OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              title={
                option.value === 'partner'
                  ? 'Husband / Wife / Girlfriend / Boyfriend'
                  : undefined
              }
              onClick={() => onChange(option.value)}
              onMouseEnter={() => setHoveredRel(option.value)}
              onMouseLeave={() => setHoveredRel(null)}
              onFocus={() => setHoveredRel(option.value)}
              onBlur={() => setHoveredRel(null)}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                selected
                  ? 'border-accent bg-accent/15 text-accent-text'
                  : 'border-line bg-elevated text-ink-muted hover:border-ink-muted/50 hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <p
        className={`text-[11px] transition-colors ${
          highlightPartner ? 'text-accent-text' : 'text-ink-muted'
        }`}
      >
        <span className="font-medium text-ink">Partner:</span>{' '}
        Husband / Wife / Girlfriend / Boyfriend
      </p>
    </div>
  );
}
