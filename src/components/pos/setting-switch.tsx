/**
 * One on/off setting. The label names the setting and never changes;
 * the track on the side and the word under it show whether it is on.
 */
export function SettingSwitch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-paper px-3 py-2 text-start ring-1 ring-line disabled:opacity-40"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-snug">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-snug text-muted">{hint}</span> : null}
      </span>
      <span className="flex shrink-0 flex-col items-center gap-1">
        <span className={`switch-track ${checked ? "is-on" : ""}`} aria-hidden="true">
          <span className="switch-knob" />
        </span>
        <span className={`text-xs font-semibold ${checked ? "text-pine" : "text-muted"}`} aria-hidden="true">
          {checked ? "פעיל" : "כבוי"}
        </span>
      </span>
    </button>
  );
}
