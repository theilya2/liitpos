import { useState } from "react";
import { FOREIGN_LANGS, cleanKioskLangs, LANG_NAME, LANG_NAME_HE, cleanI18n, dirOf, termIds, translationGaps } from "@/lib/pos/kiosk-i18n";
import { usePos } from "@/lib/pos/store";
import type { ForeignLang, KioskLang, Product, ProductText } from "@/lib/pos/types";

/** Owner screen: which languages the kiosk offers, and each kiosk product's name in them. */
export function KioskLanguages() {
  const settings = usePos((state) => state.settings);
  const products = usePos((state) => state.products);
  const updateSettings = usePos((state) => state.updateSettings);
  const langs: KioskLang[] = cleanKioskLangs(settings.kioskLangs);
  const menu = products.filter((product) => product.active && product.kiosk);
  const [lang, setLang] = useState<ForeignLang>("en");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const gaps = translationGaps(menu, lang);
  const list = onlyMissing ? menu.filter((product) => translationGaps([product], lang).missing > 0) : menu;

  function toggle(code: ForeignLang) {
    const next = langs.includes(code) ? langs.filter((item) => item !== code) : [...langs, code];
    updateSettings({ kioskLangs: next });
  }

  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
      <h2 className="text-base font-semibold">שפות בקיוסק</h2>
      <p className="text-sm text-pretty text-muted">
        הלקוח בוחר שפה במסך הפתיחה. כל לקוח חדש מתחיל בעברית. מוצר בלי תרגום מופיע בעברית. הקופה, המטבח והקבלות נשארים בעברית.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <span className="flex min-h-12 items-center justify-center rounded-xl bg-pine-soft text-sm font-medium text-pine">עברית · תמיד</span>
        {FOREIGN_LANGS.map((code) => {
          const on = langs.includes(code);
          return (
            <button
              key={code}
              type="button"
              role="switch"
              aria-checked={on}
              onClick={() => toggle(code)}
              className={`min-h-12 rounded-xl text-sm font-medium ${on ? "bg-pine-soft text-pine" : "bg-paper text-muted ring-1 ring-line"}`}
            >
              {LANG_NAME_HE[code]} · {on ? "מופיעה" : "כבויה"}
            </button>
          );
        })}
      </div>
      <h3 className="pt-2 text-sm font-semibold">תרגום המוצרים בקיוסק</h3>
      <div className="flex flex-wrap items-center gap-2">
        {FOREIGN_LANGS.map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={lang === code}
            onClick={() => setLang(code)}
            className={`min-h-12 rounded-xl px-4 text-sm font-medium ${lang === code ? "bg-pine text-pine-ink" : "bg-paper ring-1 ring-line"}`}
          >
            {LANG_NAME_HE[code]}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={onlyMissing}
          onClick={() => setOnlyMissing((value) => !value)}
          className={`min-h-12 rounded-xl px-4 text-sm ${onlyMissing ? "bg-copper-soft text-copper" : "bg-paper ring-1 ring-line"}`}
        >
          רק מה שחסר
        </button>
      </div>
      <p className="text-sm text-muted">
        {gaps.total === 0 ? "אין מוצרים בקיוסק." : gaps.missing === 0 ? `הכל מתורגם ל${LANG_NAME_HE[lang]}.` : `חסרים ${gaps.missing} מתוך ${gaps.total} שמות ותיאורים ב${LANG_NAME_HE[lang]}.`}
      </p>
      <ul className="space-y-3">
        {list.map((product) => (
          <TranslationCard key={`${product.id}:${lang}:${product.updatedAt ?? ""}`} product={product} lang={lang} />
        ))}
      </ul>
    </section>
  );
}

function TranslationCard({ product, lang }: { product: Product; lang: ForeignLang }) {
  const upsertProduct = usePos((state) => state.upsertProduct);
  const saved = product.i18n?.[lang] ?? {};
  const [draft, setDraft] = useState<ProductText>({ name: saved.name ?? "", description: saved.description ?? "", terms: { ...(saved.terms ?? {}) } });
  const terms = termIds(product);
  const dirty =
    (draft.name ?? "") !== (saved.name ?? "") ||
    (draft.description ?? "") !== (saved.description ?? "") ||
    terms.some((term) => (draft.terms?.[term.id] ?? "") !== (saved.terms?.[term.id] ?? ""));
  const dir = dirOf(lang);

  function save() {
    const i18n = cleanI18n({ ...(product.i18n ?? {}), [lang]: draft });
    upsertProduct({ ...product, i18n });
  }

  return (
    <li className="space-y-2 rounded-xl bg-paper p-3 ring-1 ring-line">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 break-words font-medium">{product.name}</p>
        {product.description ? <p className="min-w-0 truncate text-xs text-muted">{product.description}</p> : null}
      </div>
      <input
        value={draft.name ?? ""}
        lang={lang}
        dir={dir}
        maxLength={40}
        aria-label={`שם ב${LANG_NAME_HE[lang]}`}
        placeholder={`שם ב${LANG_NAME_HE[lang]} · ${LANG_NAME[lang]}`}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        className="min-h-12 w-full rounded-xl bg-surface px-3 text-sm ring-1 ring-line"
      />
      {product.description || draft.description ? (
        <textarea
          value={draft.description ?? ""}
          lang={lang}
          dir={dir}
          rows={2}
          maxLength={160}
          aria-label={`תיאור ב${LANG_NAME_HE[lang]}`}
          placeholder={`תיאור ב${LANG_NAME_HE[lang]}`}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
          className="w-full rounded-xl bg-surface px-3 py-2 text-sm ring-1 ring-line"
        />
      ) : null}
      {terms.length ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {terms.map((term) => (
            <label key={term.id} className="block">
              <span className="mb-1 block text-xs text-muted">
                {term.kind === "variant" ? "אפשרות" : term.kind === "group" ? "קבוצה" : "תוספת"}: {term.hebrew}
              </span>
              <input
                value={draft.terms?.[term.id] ?? ""}
                lang={lang}
                dir={dir}
                maxLength={40}
                onChange={(event) => setDraft({ ...draft, terms: { ...(draft.terms ?? {}), [term.id]: event.target.value } })}
                className="min-h-12 w-full rounded-xl bg-surface px-3 text-sm ring-1 ring-line"
              />
            </label>
          ))}
        </div>
      ) : null}
      {dirty ? (
        <button type="button" onClick={save} className="min-h-12 w-full rounded-xl bg-pine text-sm font-semibold text-pine-ink">
          שמירת התרגום
        </button>
      ) : null}
    </li>
  );
}
