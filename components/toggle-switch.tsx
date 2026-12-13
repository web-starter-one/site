"use client";

// One on/off switch look for the whole app — `ink` fill when on,
// `border-strong` fill when off, `surface` knob. The switch itself is
// smaller than the 44×44px tap-target rule allows for, by design (a
// standard switch shape reads oddly blown up); callers that use it in a
// list (e.g. the account page's Pour fields section) make the whole row
// clickable instead, so the effective tap target still meets the rule.
export default function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled || !onChange}
      onClick={(event) => {
        event.stopPropagation();
        onChange?.(!checked);
      }}
      className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-ink" : "bg-border-strong"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 flex-shrink-0 rounded-full bg-surface transition-transform ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}
