import assert from "node:assert/strict";
import test from "node:test";
import {
  KIOSK_TEXT,
  cleanI18n,
  cleanKioskLangs,
  cleanTags,
  dirOf,
  lineLabel,
  priceIn,
  productDescription,
  productLocaleFields,
  productName,
  ruleText,
  safeFor,
  termIds,
  termName,
  translationGaps,
} from "@/lib/pos/kiosk-i18n.ts";
import { normalizeKioskSettings } from "@/lib/pos/kiosk.ts";
import { ruleLabel } from "@/lib/pos/options.ts";
import type { Product } from "@/lib/pos/types.ts";

function product(extra: Partial<Product> = {}): Product {
  return {
    id: "p1",
    name: "קפה הפוך",
    price: 12,
    categoryId: "hot",
    sku: "1",
    favorite: false,
    active: true,
    image: null,
    trackStock: false,
    stock: 0,
    lowStock: 0,
    shelf: "off",
    kiosk: true,
    extras: [],
    ...extra,
  };
}

test("every language has every text and every tag", () => {
  const keys = Object.keys(KIOSK_TEXT.he).sort();
  for (const lang of ["ar", "en", "ru"] as const) {
    assert.deepEqual(Object.keys(KIOSK_TEXT[lang]).sort(), keys, lang);
    assert.deepEqual(Object.keys(KIOSK_TEXT[lang].tags).sort(), Object.keys(KIOSK_TEXT.he.tags).sort(), lang);
    for (const [key, value] of Object.entries(KIOSK_TEXT[lang])) {
      if (typeof value === "string") assert.ok(value.trim(), `${lang}.${key}`);
    }
  }
});

test("Hebrew and Arabic read right to left, English and Russian left to right", () => {
  assert.equal(dirOf("he"), "rtl");
  assert.equal(dirOf("ar"), "rtl");
  assert.equal(dirOf("en"), "ltr");
  assert.equal(dirOf("ru"), "ltr");
});

test("prices keep Latin digits in every language", () => {
  for (const lang of ["he", "ar", "en", "ru"] as const) {
    const text = priceIn(14.5, lang);
    assert.match(text, /14[.,]50/, lang);
    assert.match(text, /₪|ILS/, lang);
  }
});

test("kiosk languages always start with Hebrew and keep a fixed order", () => {
  assert.deepEqual(cleanKioskLangs(undefined), ["he", "ar", "en", "ru"]);
  assert.deepEqual(cleanKioskLangs(["ru", "en", "xx"]), ["he", "en", "ru"]);
  assert.deepEqual(cleanKioskLangs([]), ["he"]);
  assert.deepEqual(normalizeKioskSettings({ kioskLangs: ["ar"] }).kioskLangs, ["he", "ar"]);
  assert.deepEqual(normalizeKioskSettings({}).kioskLangs, ["he", "ar", "en", "ru"]);
});

test("names fall back to Hebrew when a translation is missing", () => {
  const item = product({ description: "חם", i18n: { en: { name: "Latte" } } });
  assert.equal(productName(item, "en"), "Latte");
  assert.equal(productName(item, "ru"), "קפה הפוך");
  assert.equal(productName(item, "he"), "קפה הפוך");
  assert.equal(productDescription(item, "en"), "חם");
  assert.equal(termName(item, "en", "big", "גדול"), "גדול");
});

test("a cart line reads in the kiosk language but the sale keeps the Hebrew name", () => {
  const item = product({
    variants: [{ id: "big", name: "גדול", price: 14, sku: "", barcode: "", stock: 0, active: true }],
    i18n: { en: { name: "Latte", terms: { big: "Large", oat: "Oat milk" } } },
  });
  const line = { productId: "p1", variantId: "big", name: "קפה הפוך · גדול · שיבולת", modifiers: [{ groupId: "g", optionId: "oat", name: "שיבולת", price: 3 }] };
  assert.equal(lineLabel(line, [item], "en"), "Latte · Large · Oat milk");
  assert.equal(lineLabel(line, [item], "he"), line.name);
  assert.equal(lineLabel({ ...line, productId: "gone" }, [item], "en"), line.name);
});

test("clean drops junk and unknown tags", () => {
  assert.deepEqual(cleanTags(["milk", "bogus", "vegan", "milk"]), ["milk", "vegan"]);
  assert.deepEqual(cleanTags("milk"), []);
  assert.deepEqual(cleanI18n({ en: { name: "  Tea ", terms: { a: "x", b: 4 } }, fr: { name: "Thé" }, ru: { name: "" } }), { en: { name: "Tea", terms: { a: "x" } } });
  assert.deepEqual(cleanI18n(null), {});
});

test("allergen filter hides only products that list the allergen", () => {
  const nuts = product({ tags: ["nuts", "vegan"] });
  const plain = product({ tags: ["vegan"] });
  const unknown = product();
  assert.equal(safeFor(nuts, ["nuts"]), false);
  assert.equal(safeFor(plain, ["nuts"]), true);
  assert.equal(safeFor(unknown, ["nuts"]), true);
  assert.equal(safeFor(nuts, []), true);
});

test("demo text only shows while the demo product keeps its demo name, and never sets allergens", () => {
  const kept = productLocaleFields({ id: "p-espresso", name: "אספרסו" });
  assert.equal(kept.i18n?.en?.name, "Espresso");
  assert.deepEqual(kept.tags, []);
  const renamed = productLocaleFields({ id: "p-espresso", name: "פוקאצ׳ה" });
  assert.deepEqual(renamed.i18n, {});
  assert.equal(renamed.description, "");
  const saved = productLocaleFields({ id: "p-espresso", name: "אספרסו", i18n: {}, description: "" });
  assert.deepEqual(saved.i18n, {});
});

test("Hebrew rule labels match the register", () => {
  const groups = [
    { min: 1, max: 1, options: [{}, {}] },
    { min: 0, max: 2, options: [{}, {}] },
    { min: 0, max: 1, options: [{}, {}, {}] },
    { min: 2, max: 2, options: [{}, {}, {}] },
    { min: 1, max: 3, options: [{}, {}, {}, {}] },
  ];
  for (const group of groups) {
    const full = { id: "g", name: "g", required: false, ...group, options: group.options.map((_, index) => ({ id: String(index), name: "", price: 0 })) };
    assert.equal(ruleText(full, KIOSK_TEXT.he), ruleLabel(full));
  }
});

test("translation gaps count names, descriptions and option names", () => {
  const item = product({ description: "חם", extras: [{ id: "shot", name: "שוט", price: 4 }], i18n: { en: { name: "Latte", terms: { shot: "Extra shot" } } } });
  assert.deepEqual(termIds(item).map((term) => term.id), ["legacy-extras", "shot"]);
  assert.deepEqual(translationGaps([item], "en"), { missing: 2, total: 4 });
  assert.deepEqual(translationGaps([item], "ar"), { missing: 4, total: 4 });
});
