import { ModalFrame } from "@/components/pos/modal-frame";
import { useMemo, useState } from "react";
import { Check, Minus, Plus, X } from "lucide-react";
import { KIOSK_TEXT, allergensOf, dietOf, priceIn, productDescription, productName, ruleText, termName } from "@/lib/pos/kiosk-i18n";
import { activeVariants, buildConfiguredLine, groupsFor, stockOnHand } from "@/lib/pos/options";
import type { CartLine, KioskLang, ModifierGroup, Product } from "@/lib/pos/types";

type Step = { kind: "variant" } | { kind: "group"; group: ModifierGroup };

export function OptionSheet({
  product,
  presetVariantId,
  taken,
  onClose,
  onAdd,
  initialQty = 1,
  lang,
}: {
  product: Product;
  presetVariantId?: string | null;
  taken: (variantId: string | null) => number;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
  initialQty?: number;
  /** Set on the customer kiosk. The register leaves it out and stays in Hebrew. */
  lang?: KioskLang;
}) {
  const shown = lang ?? "he";
  const t = KIOSK_TEXT[shown];
  const price = (value: number) => priceIn(value, shown);
  const term = (id: string, hebrew: string) => termName(product, shown, id, hebrew);
  const description = lang ? productDescription(product, lang) : "";
  const allergens = lang ? allergensOf(product) : [];
  const diet = lang ? dietOf(product) : [];
  const variants = activeVariants(product);
  const groups = groupsFor(product);
  const steps = useMemo<Step[]>(() => {
    const list: Step[] = [];
    if (variants.length && !presetVariantId) list.push({ kind: "variant" });
    for (const group of groups) list.push({ kind: "group", group });
    return list;
  }, [groups, presetVariantId, variants.length]);
  const [step, setStep] = useState(0);
  const [variantId, setVariantId] = useState<string | null>(presetVariantId ?? null);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(Math.max(1, Math.round(initialQty)));
  const [error, setError] = useState("");
  const current = steps[step] ?? null;
  const last = step >= steps.length - 1;
  const chosenVariant = variants.find((variant) => variant.id === variantId) ?? null;
  const preview = buildConfiguredLine({
    product,
    variantId,
    picks: Object.entries(picks).flatMap(([groupId, ids]) => ids.map((optionId) => ({ groupId, optionId }))),
    qty,
  });
  const cap = product.trackStock
    ? Math.max(0, stockOnHand(product, variantId) - taken(variantId))
    : 99;

  function toggle(group: ModifierGroup, optionId: string) {
    setPicks((currentPicks) => {
      const selected = currentPicks[group.id] ?? [];
      if (group.max <= 1) return { ...currentPicks, [group.id]: selected.includes(optionId) ? [] : [optionId] };
      if (selected.includes(optionId)) return { ...currentPicks, [group.id]: selected.filter((id) => id !== optionId) };
      if (selected.length >= group.max) return currentPicks;
      return { ...currentPicks, [group.id]: [...selected, optionId] };
    });
    setError("");
  }

  function stepReady(): boolean {
    if (!current) return true;
    if (current.kind === "variant") return Boolean(variantId);
    const count = (picks[current.group.id] ?? []).length;
    return count >= current.group.min && count <= current.group.max;
  }

  function add() {
    const line = buildConfiguredLine({
      product,
      variantId,
      picks: Object.entries(picks).flatMap(([groupId, ids]) => ids.map((optionId) => ({ groupId, optionId }))),
      qty,
    });
    if (!line) {
      setError(t.missingChoice);
      return;
    }
    if (product.trackStock && qty > cap) {
      setError(t.notEnough);
      return;
    }
    onAdd(line);
  }

  return (
    <ModalFrame onClose={onClose} label={product.name} showClose={false} className="scroll-pane max-h-full min-h-0 w-full max-w-lg rounded-t-3xl bg-surface p-4 text-ink sm:max-w-xl sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{productName(product, shown)}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="flex h-12 w-12 items-center justify-center rounded-full bg-paper">
            <X className="size-5" />
          </button>
        </div>
        <p className="text-2xl font-semibold tabular-nums text-copper">{preview ? price(preview.unitPrice) : price(chosenVariant?.price ?? product.price)}</p>
        {description ? <p className="mt-1 text-sm text-pretty text-muted">{description}</p> : null}
        {diet.length || allergens.length ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            {diet.map((tag) => (
              <span key={tag} className="rounded-full bg-pine-soft px-2 py-1 font-medium text-pine">{t.tags[tag]}</span>
            ))}
            {allergens.length ? <span className="kiosk-allergens rounded-full bg-copper-soft px-2 py-1 font-medium text-copper">{t.contains}: {allergens.map((tag) => t.tags[tag]).join(", ")}</span> : null}
          </div>
        ) : null}
        {steps.length > 1 ? <p className="mt-1 text-sm text-muted">{t.step(step + 1, steps.length)}</p> : null}
        {current?.kind === "variant" ? (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">{t.chooseOption}</p>
            {variants.map((variant) => {
              const left = product.trackStock ? variant.stock - taken(variant.id) : null;
              const out = left !== null && left <= 0;
              const on = variantId === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  disabled={out}
                  aria-pressed={on}
                  onClick={() => {
                    setVariantId(variant.id);
                    setQty(1);
                    setError("");
                  }}
                  className={`flex min-h-12 w-full items-center justify-between rounded-2xl px-4 text-start disabled:opacity-40 ${on ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Check className={`size-4 shrink-0 ${on ? "" : "opacity-0"}`} aria-hidden="true" />
                    {term(variant.id, variant.name)}
                  </span>
                  <span className="tabular-nums">{price(variant.price)}{variant.sku && !lang ? ` · ${variant.sku}` : ""}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {current?.kind === "group" ? (
          <div className="mt-4 space-y-2">
            <p className="text-sm font-medium">{term(current.group.id, current.group.name)} · {ruleText(current.group, t)}</p>
            {current.group.options.map((option) => {
              const on = (picks[current.group.id] ?? []).includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(current.group, option.id)}
                  className={`flex min-h-12 w-full items-center justify-between rounded-2xl px-4 text-start ${on ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Check className={`size-4 shrink-0 ${on ? "" : "opacity-0"}`} aria-hidden="true" />
                    {term(option.id, option.name)}
                  </span>
                  <span className="tabular-nums">{option.price ? `+${price(option.price)}` : t.included}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {last ? (
          <div className="mt-4 flex items-center justify-center gap-4">
            <button type="button" aria-label={t.less} onClick={() => setQty((value) => Math.max(1, value - 1))} className="flex h-12 w-12 items-center justify-center rounded-full bg-paper ring-1 ring-line">
              <Minus aria-hidden="true" />
            </button>
            <span className="w-8 text-center text-xl font-semibold tabular-nums">{qty}</span>
            <button type="button" aria-label={t.more} onClick={() => setQty((value) => Math.min(cap || 1, value + 1))} className="flex h-12 w-12 items-center justify-center rounded-full bg-paper ring-1 ring-line">
              <Plus aria-hidden="true" />
            </button>
          </div>
        ) : null}
        {error ? <p className="mt-3 text-sm text-copper">{error}</p> : null}
        <div className={`mt-4 grid gap-2 ${step > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
          {step > 0 ? (
            <button type="button" onClick={() => setStep((value) => value - 1)} className="min-h-12 rounded-2xl bg-paper text-sm font-medium ring-1 ring-line">
              {t.back}
            </button>
          ) : null}
          {last ? (
            <button type="button" disabled={!stepReady()} onClick={add} className="min-h-14 rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40">
              {t.addToCart}
            </button>
          ) : (
            <button type="button" disabled={!stepReady()} onClick={() => setStep((value) => value + 1)} className="min-h-14 rounded-2xl bg-pine text-lg font-semibold text-pine-ink disabled:opacity-40">
              {t.next}
            </button>
          )}
        </div>
    </ModalFrame>
  );
}
