import { useEffect, useState, type ReactNode } from "react";

export type SectionLink = { id: string; label: string };

/**
 * Sticky row of section buttons for long back-office pages.
 * Shows where you are and jumps straight to a section, so nothing hides
 * at the bottom of one endless scroll.
 */
export function SectionNav({ label, sections }: { label: string; sections: SectionLink[] }) {
  const [active, setActive] = useState(sections[0]?.id ?? "");

  useEffect(() => {
    const nodes = sections.map((section) => document.getElementById(section.id)).filter((node): node is HTMLElement => Boolean(node));
    if (!nodes.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting ? entry.boundingClientRect.top : Number.POSITIVE_INFINITY);
        let best = "";
        let bestTop = Number.POSITIVE_INFINITY;
        for (const [id, top] of visible) {
          if (top < bestTop) {
            best = id;
            bestTop = top;
          }
        }
        if (best) setActive(best);
      },
      { rootMargin: "-20% 0px -55% 0px" },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [sections]);

  function jump(id: string) {
    const node = document.getElementById(id);
    if (!node) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    setActive(id);
    const heading = node.querySelector<HTMLElement>("h2");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }

  return (
    <nav aria-label={label} className="section-nav no-print">
      <div className="flex gap-2 overflow-x-auto px-3 py-2">
        {sections.map((section) => {
          const on = section.id === active;
          return (
            <button
              key={section.id}
              type="button"
              aria-current={on ? "location" : undefined}
              onClick={() => jump(section.id)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap ${on ? "bg-pine text-pine-ink" : "bg-surface ring-1 ring-line"}`}
            >
              {section.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** A titled back-office section that SectionNav can jump to. */
export function PageSection({ id, title, description, action, tone = "plain", children }: { id: string; title: string; description?: string; action?: ReactNode; tone?: "plain" | "danger"; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`page-section rounded-2xl p-4 ${tone === "danger" ? "bg-copper-soft" : "bg-surface ring-1 ring-line"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className={`text-lg font-semibold outline-none ${tone === "danger" ? "text-[#9d174d]" : ""}`}>
            {title}
          </h2>
          {description ? <p className="mt-1 text-sm text-pretty text-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
