"use client";

// One single-select chip row look for the whole app — same active/
// inactive treatment as the Fire App gallery's sort pills (`accent` fill +
// `accent-ink` text when active; a low white-alpha fill + `muted-strong`
// text, `ink` on hover, when not), just wired as a radiogroup instead of a
// sort control. Used by the pour edit panel's milk-type row (U2).
export default function ChipSelect<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => {
        const isActive = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onChange(option)}
            className={`flex h-9 flex-shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${
              isActive ? "bg-accent text-accent-ink" : "bg-white/10 text-muted-strong hover:text-ink"
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
