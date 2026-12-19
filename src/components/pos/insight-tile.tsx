export function Tile({
  label,
  value,
  strong,
  tone,
  ltr,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "up" | "down";
  ltr?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-surface p-3 ring-1 ring-line">
      <p className="text-xs text-muted">{label}</p>
      <p
        className={`mt-1 tabular-nums ${strong ? "text-xl font-bold" : "text-lg font-semibold"} ${tone === "up" ? "text-[#0b7a57]" : tone === "down" ? "text-copper" : ""}`}
      >
        <span dir={ltr ? "ltr" : undefined}>{value}</span>
      </p>
    </div>
  );
}
