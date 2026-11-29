import { RELATIONSHIP_OPTIONS } from '../lib/profile';
import type { RelationshipType } from '../types/conditions';

interface RelationshipPickerProps {
  value: RelationshipType;
  onChange: (value: RelationshipType) => void;
  label?: string;
}

/**
 * Custom dark-mode selectable chip grid for picking a household member's relationship.
 */
export function RelationshipPicker({
  value,
  onChange,
  label = 'Relationship',
}: RelationshipPickerProps): JSX.Element {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-slate-300">{label}</span>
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
              onClick={() => onChange(option.value)}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-400 ${
                selected
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/10 bg-slate-900/80 text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
