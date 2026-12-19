import {
  ALLERGEN_TAGS,
  DIET_TAGS,
  KIOSK_LANGS,
  type AllergenTag,
  type ChosenModifier,
  type ForeignLang,
  type KioskLang,
  type ModifierGroup,
  type Product,
  type ProductI18n,
  type ProductTag,
  type ProductText,
} from "@/lib/pos/types";

/**
 * Everything the customer kiosk shows in Hebrew, Arabic, English and Russian.
 * The Arabic, English and Russian wording was machine-written and should be read by a native speaker.
 * Staff screens, receipts and the kitchen stay in Hebrew: a line keeps its Hebrew name in the sale.
 */

export const FOREIGN_LANGS: ForeignLang[] = ["ar", "en", "ru"];

export const ALL_TAGS: ProductTag[] = [...ALLERGEN_TAGS, ...DIET_TAGS];

/** Each language written in its own script, so a customer finds theirs. */
export const LANG_NAME: Record<KioskLang, string> = {
  he: "עברית",
  ar: "العربية",
  en: "English",
  ru: "Русский",
};

/** Hebrew names for the owner's screens. */
export const LANG_NAME_HE: Record<KioskLang, string> = {
  he: "עברית",
  ar: "ערבית",
  en: "אנגלית",
  ru: "רוסית",
};

export function isKioskLang(value: unknown): value is KioskLang {
  return typeof value === "string" && (KIOSK_LANGS as readonly string[]).includes(value);
}

export function dirOf(lang: KioskLang): "rtl" | "ltr" {
  return lang === "he" || lang === "ar" ? "rtl" : "ltr";
}

/** Prices use Latin digits in every language, as on Israeli price tags. */
const PRICE_LOCALE: Record<KioskLang, string> = {
  he: "he-IL",
  ar: "ar-IL-u-nu-latn",
  en: "en-IL",
  ru: "ru-RU",
};

export function priceIn(value: number, lang: KioskLang): string {
  return new Intl.NumberFormat(PRICE_LOCALE[lang], {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Languages the kiosk offers: Hebrew first, then the owner's picks in a fixed order. */
export function cleanKioskLangs(value: unknown): KioskLang[] {
  if (!Array.isArray(value)) return [...KIOSK_LANGS];
  const picked = new Set(value.filter(isKioskLang));
  return KIOSK_LANGS.filter((lang) => lang === "he" || picked.has(lang));
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanText(value: unknown): ProductText | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const out: ProductText = {};
  const name = text(raw.name, 40);
  const description = text(raw.description, 160);
  if (name) out.name = name;
  if (description) out.description = description;
  if (raw.terms && typeof raw.terms === "object" && !Array.isArray(raw.terms)) {
    const terms: Record<string, string> = {};
    let count = 0;
    for (const [id, term] of Object.entries(raw.terms as Record<string, unknown>)) {
      const clean = text(term, 40);
      if (!clean || !id || id.length > 60) continue;
      terms[id] = clean;
      count += 1;
      if (count >= 80) break;
    }
    if (count) out.terms = terms;
  }
  return out.name || out.description || out.terms ? out : null;
}

export function cleanI18n(value: unknown): ProductI18n {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: ProductI18n = {};
  for (const lang of FOREIGN_LANGS) {
    const entry = cleanText(raw[lang]);
    if (entry) out[lang] = entry;
  }
  return out;
}

export function cleanTags(value: unknown): ProductTag[] {
  if (!Array.isArray(value)) return [];
  const picked = new Set(value.filter((tag): tag is ProductTag => typeof tag === "string" && (ALL_TAGS as string[]).includes(tag)));
  return ALL_TAGS.filter((tag) => picked.has(tag));
}

/**
 * Kiosk fields for a product read from storage or the cloud.
 * A demo product that still has its demo name gets sample translations until it is saved.
 * Allergens are never filled in for the owner: only what they ticked is shown.
 */
export function productLocaleFields(value: { id: string; name?: unknown; description?: unknown; i18n?: unknown; tags?: unknown }): Pick<Product, "description" | "i18n" | "tags"> {
  const seed = DEMO_LOCALE[value.id];
  const demo = seed && seed.hebrew === value.name ? seed : null;
  return {
    description: value.description === undefined && demo ? (demo.description ?? "") : text(value.description, 160),
    i18n: value.i18n === undefined && demo ? cleanI18n(demo.i18n) : cleanI18n(value.i18n),
    tags: cleanTags(value.tags),
  };
}

export function productName(product: Pick<Product, "name" | "i18n">, lang: KioskLang): string {
  if (lang === "he") return product.name;
  return product.i18n?.[lang]?.name || product.name;
}

export function productDescription(product: Pick<Product, "description" | "i18n">, lang: KioskLang): string {
  if (lang === "he") return product.description ?? "";
  return product.i18n?.[lang]?.description || product.description || "";
}

/** A variant, group or option name in the kiosk language, or the Hebrew name when none was entered. */
export function termName(product: Pick<Product, "i18n">, lang: KioskLang, id: string, hebrew: string): string {
  if (lang === "he") return hebrew;
  return product.i18n?.[lang]?.terms?.[id] || hebrew;
}

/** How a cart line reads to the customer. The sale itself keeps the Hebrew name for staff. */
export function lineLabel(
  line: { productId: string | null; variantId?: string | null; name: string; modifiers?: ChosenModifier[] },
  products: Product[],
  lang: KioskLang,
): string {
  if (lang === "he") return line.name;
  const product = line.productId ? products.find((item) => item.id === line.productId) : undefined;
  if (!product) return line.name;
  const parts = [productName(product, lang)];
  const variant = line.variantId ? product.variants?.find((item) => item.id === line.variantId) : undefined;
  if (variant) parts.push(termName(product, lang, variant.id, variant.name));
  for (const modifier of line.modifiers ?? []) parts.push(termName(product, lang, modifier.optionId, modifier.name));
  return parts.join(" · ");
}

export function allergensOf(product: Pick<Product, "tags">): AllergenTag[] {
  return (product.tags ?? []).filter((tag): tag is AllergenTag => (ALLERGEN_TAGS as readonly string[]).includes(tag));
}

export function dietOf(product: Pick<Product, "tags">): ProductTag[] {
  return (product.tags ?? []).filter((tag) => (DIET_TAGS as readonly string[]).includes(tag));
}

/** True when the product lists none of the allergens the customer wants to avoid. */
export function safeFor(product: Pick<Product, "tags">, avoid: AllergenTag[]): boolean {
  if (!avoid.length) return true;
  const has = new Set(allergensOf(product));
  return avoid.every((tag) => !has.has(tag));
}

/** How many names and descriptions are still missing in one language, out of how many. */
export function translationGaps(products: Product[], lang: ForeignLang): { missing: number; total: number } {
  let missing = 0;
  let total = 0;
  for (const product of products) {
    const entry = product.i18n?.[lang];
    total += 1;
    if (!entry?.name) missing += 1;
    if (product.description) {
      total += 1;
      if (!entry?.description) missing += 1;
    }
    for (const id of termIds(product)) {
      total += 1;
      if (!entry?.terms?.[id.id]) missing += 1;
    }
  }
  return { missing, total };
}

/** Every variant, group and option name a product shows on the kiosk, with its Hebrew text. */
export function termIds(product: Pick<Product, "variants" | "modifierGroups" | "extras">): { id: string; hebrew: string; kind: "variant" | "group" | "option" }[] {
  const out: { id: string; hebrew: string; kind: "variant" | "group" | "option" }[] = [];
  for (const variant of product.variants ?? []) {
    if (variant.active !== false) out.push({ id: variant.id, hebrew: variant.name, kind: "variant" });
  }
  const groups: ModifierGroup[] = product.modifierGroups?.length
    ? product.modifierGroups
    : product.extras?.length
      ? [{ id: "legacy-extras", name: "תוספות", required: false, min: 0, max: product.extras.length, options: product.extras.map((extra) => ({ ...extra })) }]
      : [];
  for (const group of groups) {
    out.push({ id: group.id, hebrew: group.name, kind: "group" });
    for (const option of group.options) out.push({ id: option.id, hebrew: option.name, kind: "option" });
  }
  return out;
}

export type KioskText = {
  tagline: string;
  reorder: string;
  emptyMenu: string;
  from: (price: string) => string;
  toPay: string;
  deal: string;
  tapToOrder: string;
  stillHere: string;
  keepGoing: string;
  order: string;
  alsoLike: string;
  notToday: (names: string) => string;
  close: string;
  thanks: string;
  yourNumber: string;
  weWillCall: string;
  payment: string;
  phoneLabel: string;
  phoneBad: string;
  cash: string;
  card: string;
  club: string;
  payAtCounter: string;
  installments: string;
  firstThen: (first: string, rest: string) => string;
  waitingTerminal: string;
  approved: string;
  sendToTerminal: string;
  terminalMissing: string;
  terminalMissingHelp: string;
  terminalAndroid: string;
  terminalPinpad: string;
  cannotClose: string;
  chargedNotSaved: string;
  payFailed: string;
  notReady: string;
  returningHelp: string;
  phone: string;
  search: string;
  hello: (name: string) => string;
  helloPlain: string;
  lastOrder: string;
  orderAgain: string;
  lastUnavailable: string;
  noLastOrder: string;
  somethingElse: string;
  language: string;
  accessibility: string;
  accessibilityOn: string;
  accessibilityHelp: string;
  allergens: string;
  allergenTitle: string;
  allergenHelp: string;
  allergenNote: string;
  hidden: (count: number) => string;
  showAll: string;
  done: string;
  contains: string;
  cartStatus: (count: number, total: string) => string;
  chooseOption: string;
  step: (now: number, of: number) => string;
  back: string;
  next: string;
  addToCart: string;
  included: string;
  missingChoice: string;
  notEnough: string;
  less: string;
  more: string;
  chooseOne: string;
  optional: string;
  upTo: (max: number) => string;
  chooseN: (count: number) => string;
  between: (min: number, max: number) => string;
  tags: Record<ProductTag, string>;
};

const HE: KioskText = {
  tagline: "הזמנה עצמית · מחירים כוללים מע״מ",
  reorder: "הזמנה חוזרת",
  emptyMenu: "התפריט עדיין ריק. בעל העסק מסמן מוצרים כ״מופיע בקיוסק״.",
  from: (price) => `מ־${price}`,
  toPay: "לתשלום",
  deal: "מבצע",
  tapToOrder: "לחצו להזמנה",
  stillHere: "עדיין כאן?",
  keepGoing: "כן, ממשיכים",
  order: "ההזמנה",
  alsoLike: "אולי גם",
  notToday: (names) => `לא זמין היום: ${names}`,
  close: "סגירה",
  thanks: "תודה",
  yourNumber: "מספר ההזמנה שלכם",
  weWillCall: "נקרא לכם כשהיא מוכנה",
  payment: "תשלום",
  phoneLabel: "טלפון נייד (לא חובה) · כדי להזמין שוב בלחיצה בפעם הבאה",
  phoneBad: "המספר לא נראה כמו נייד. אפשר לתקן או להשאיר ריק.",
  cash: "מזומן",
  card: "אשראי",
  club: "מועדון",
  payAtCounter: "אישור ותשלום בדלפק",
  installments: "תשלומים",
  firstThen: (first, rest) => `ראשון ${first} ואז ${rest}`,
  waitingTerminal: "ממתינים למסוף…",
  approved: "אושר",
  sendToTerminal: "שליחה למסוף",
  terminalMissing: "המסוף לא הוגדר",
  terminalMissingHelp: "המסוף לא הוגדר. אפשר לשלם במזומן בדלפק.",
  terminalAndroid: "מסופון אנדרואיד",
  terminalPinpad: "פינפד",
  cannotClose: "אי אפשר לסגור את ההזמנה. בדקו מלאי או נעילת שבוע.",
  chargedNotSaved: "החיוב אושר אבל ההזמנה לא נשמרה. פנו לקופה.",
  payFailed: "התשלום לא עבר",
  notReady: "הקופה עדיין לא מוכנה להפיק חשבוניות. פנו לקופה.",
  returningHelp: "מקלידים את הנייד שמסרתם בהזמנה הקודמת.",
  phone: "טלפון נייד",
  search: "חיפוש",
  hello: (name) => `שלום ${name}!`,
  helloPlain: "שלום!",
  lastOrder: "ההזמנה האחרונה שלכם",
  orderAgain: "להזמין שוב",
  lastUnavailable: "הפריטים מההזמנה הקודמת לא זמינים היום.",
  noLastOrder: "לא מצאנו הזמנה קודמת עם המספר הזה.",
  somethingElse: "להזמין משהו אחר",
  language: "שפה",
  accessibility: "נגישות",
  accessibilityOn: "מצב נגישות פעיל",
  accessibilityHelp: "טקסט גדול, ניגודיות גבוהה, בלי אנימציות, והכפתורים בחלק התחתון של המסך.",
  allergens: "אלרגנים",
  allergenTitle: "מה לא מתאים לכם?",
  allergenHelp: "מסמנים אלרגנים, ונסתיר מוצרים שמכילים אותם.",
  allergenNote: "המידע נמסר על ידי העסק. ברגישות חמורה כדאי לשאול את הצוות לפני ההזמנה.",
  hidden: (count) => (count === 1 ? "מוצר אחד מוסתר לפי הסינון" : `${count} מוצרים מוסתרים לפי הסינון`),
  showAll: "הצגת הכל",
  done: "סיום",
  contains: "מכיל",
  cartStatus: (count, total) => (count === 0 ? "העגלה ריקה" : `בעגלה ${count} פריטים, סך הכל ${total}`),
  chooseOption: "בחרו אפשרות",
  step: (now, of) => `שלב ${now} מתוך ${of}`,
  back: "חזרה",
  next: "הבא",
  addToCart: "הוסף לעגלה",
  included: "כלול",
  missingChoice: "חסרה בחירה.",
  notEnough: "אין מספיק במלאי.",
  less: "הקטנת כמות",
  more: "הגדלת כמות",
  chooseOne: "בחרו אחד",
  optional: "לא חובה",
  upTo: (max) => `עד ${max}`,
  chooseN: (count) => `בחרו ${count}`,
  between: (min, max) => `בין ${min} ל-${max}`,
  tags: {
    gluten: "גלוטן",
    milk: "חלב",
    eggs: "ביצים",
    peanuts: "בוטנים",
    nuts: "אגוזים",
    sesame: "שומשום",
    soy: "סויה",
    fish: "דגים",
    crustaceans: "סרטנים",
    molluscs: "רכיכות",
    celery: "סלרי",
    mustard: "חרדל",
    sulphites: "סולפיטים",
    lupin: "תורמוס",
    vegan: "טבעוני",
    vegetarian: "צמחוני",
    glutenFree: "ללא גלוטן",
    spicy: "חריף",
  },
};

const AR: KioskText = {
  tagline: "طلب ذاتي · الأسعار تشمل ضريبة القيمة المضافة",
  reorder: "إعادة الطلب",
  emptyMenu: "القائمة فارغة حاليًا.",
  from: (price) => `من ${price}`,
  toPay: "إلى الدفع",
  deal: "عرض",
  tapToOrder: "اضغطوا للطلب",
  stillHere: "هل ما زلتم هنا؟",
  keepGoing: "نعم، نتابع",
  order: "الطلب",
  alsoLike: "قد يعجبكم أيضًا",
  notToday: (names) => `غير متوفر اليوم: ${names}`,
  close: "إغلاق",
  thanks: "شكرًا",
  yourNumber: "رقم طلبكم",
  weWillCall: "سننادي عليكم عندما يكون جاهزًا",
  payment: "الدفع",
  phoneLabel: "رقم الهاتف المحمول (اختياري) · لإعادة الطلب بضغطة في المرة القادمة",
  phoneBad: "الرقم لا يبدو كرقم هاتف محمول. يمكن تصحيحه أو تركه فارغًا.",
  cash: "نقدًا",
  card: "بطاقة ائتمان",
  club: "بطاقة النادي",
  payAtCounter: "تأكيد والدفع عند المنضدة",
  installments: "دفعات",
  firstThen: (first, rest) => `الأولى ${first} ثم ${rest}`,
  waitingTerminal: "بانتظار جهاز الدفع…",
  approved: "تمت الموافقة",
  sendToTerminal: "إرسال إلى جهاز الدفع",
  terminalMissing: "جهاز الدفع غير مُعدّ",
  terminalMissingHelp: "جهاز الدفع غير مُعدّ. يمكن الدفع نقدًا عند المنضدة.",
  terminalAndroid: "جهاز أندرويد",
  terminalPinpad: "جهاز بطاقات",
  cannotClose: "تعذّر إتمام الطلب. يرجى التوجه إلى المنضدة.",
  chargedNotSaved: "تمت الموافقة على الدفع لكن الطلب لم يُحفظ. يرجى التوجه إلى الصندوق.",
  payFailed: "لم يتم الدفع",
  notReady: "الصندوق غير جاهز بعد لإصدار الفواتير. يرجى التوجه إلى الصندوق.",
  returningHelp: "أدخلوا رقم الهاتف المحمول الذي استخدمتموه في الطلب السابق.",
  phone: "رقم الهاتف المحمول",
  search: "بحث",
  hello: (name) => `مرحبًا ${name}!`,
  helloPlain: "مرحبًا!",
  lastOrder: "طلبكم الأخير",
  orderAgain: "اطلبوا مرة أخرى",
  lastUnavailable: "أصناف الطلب السابق غير متوفرة اليوم.",
  noLastOrder: "لم نجد طلبًا سابقًا بهذا الرقم.",
  somethingElse: "طلب شيء آخر",
  language: "اللغة",
  accessibility: "إتاحة",
  accessibilityOn: "وضع الإتاحة مفعّل",
  accessibilityHelp: "نص كبير، تباين عالٍ، بدون حركة، والأزرار في الجزء السفلي من الشاشة.",
  allergens: "مسببات الحساسية",
  allergenTitle: "ما الذي لا يناسبكم؟",
  allergenHelp: "اختاروا مسببات الحساسية وسنخفي المنتجات التي تحتوي عليها.",
  allergenNote: "المعلومات من المحل. في حالة الحساسية الشديدة يُفضّل سؤال الطاقم قبل الطلب.",
  hidden: (count) => (count === 1 ? "منتج واحد مخفي حسب التصفية" : `${count} منتجات مخفية حسب التصفية`),
  showAll: "عرض الكل",
  done: "تم",
  contains: "يحتوي على",
  cartStatus: (count, total) => (count === 0 ? "السلة فارغة" : `في السلة ${count} أصناف، المجموع ${total}`),
  chooseOption: "اختاروا خيارًا",
  step: (now, of) => `خطوة ${now} من ${of}`,
  back: "رجوع",
  next: "التالي",
  addToCart: "إضافة إلى السلة",
  included: "مشمول",
  missingChoice: "ينقص اختيار.",
  notEnough: "لا تتوفر كمية كافية.",
  less: "تقليل الكمية",
  more: "زيادة الكمية",
  chooseOne: "اختاروا واحدًا",
  optional: "اختياري",
  upTo: (max) => `حتى ${max}`,
  chooseN: (count) => `اختاروا ${count}`,
  between: (min, max) => `بين ${min} و-${max}`,
  tags: {
    gluten: "غلوتين",
    milk: "حليب",
    eggs: "بيض",
    peanuts: "فول سوداني",
    nuts: "مكسرات",
    sesame: "سمسم",
    soy: "صويا",
    fish: "سمك",
    crustaceans: "قشريات",
    molluscs: "رخويات",
    celery: "كرفس",
    mustard: "خردل",
    sulphites: "كبريتيت",
    lupin: "ترمس",
    vegan: "نباتي صرف",
    vegetarian: "نباتي",
    glutenFree: "خالٍ من الغلوتين",
    spicy: "حار",
  },
};

const EN: KioskText = {
  tagline: "Self-order · Prices include VAT",
  reorder: "Order again",
  emptyMenu: "The menu is empty right now.",
  from: (price) => `from ${price}`,
  toPay: "Checkout",
  deal: "Deal",
  tapToOrder: "Tap to order",
  stillHere: "Still there?",
  keepGoing: "Yes, continue",
  order: "Your order",
  alsoLike: "You might also like",
  notToday: (names) => `Not available today: ${names}`,
  close: "Close",
  thanks: "Thank you",
  yourNumber: "Your order number",
  weWillCall: "We'll call you when it's ready",
  payment: "Payment",
  phoneLabel: "Mobile number (optional) · to reorder with one tap next time",
  phoneBad: "That doesn't look like a mobile number. Fix it or leave it empty.",
  cash: "Cash",
  card: "Card",
  club: "Club card",
  payAtCounter: "Confirm and pay at the counter",
  installments: "Installments",
  firstThen: (first, rest) => `First ${first}, then ${rest}`,
  waitingTerminal: "Waiting for the card reader…",
  approved: "Approved",
  sendToTerminal: "Send to card reader",
  terminalMissing: "Card reader not set up",
  terminalMissingHelp: "The card reader isn't set up. You can pay cash at the counter.",
  terminalAndroid: "Android reader",
  terminalPinpad: "PIN pad",
  cannotClose: "We couldn't complete the order. Please ask at the counter.",
  chargedNotSaved: "The payment went through but the order wasn't saved. Please go to the counter.",
  payFailed: "The payment didn't go through",
  notReady: "The register isn't ready to issue invoices yet. Please go to the counter.",
  returningHelp: "Type the mobile number you gave on your last order.",
  phone: "Mobile number",
  search: "Search",
  hello: (name) => `Hello ${name}!`,
  helloPlain: "Hello!",
  lastOrder: "Your last order",
  orderAgain: "Order again",
  lastUnavailable: "The items from your last order aren't available today.",
  noLastOrder: "We didn't find a previous order with this number.",
  somethingElse: "Order something else",
  language: "Language",
  accessibility: "Accessibility",
  accessibilityOn: "Accessibility mode on",
  accessibilityHelp: "Large text, high contrast, no motion, and buttons in the lower part of the screen.",
  allergens: "Allergens",
  allergenTitle: "What should we avoid?",
  allergenHelp: "Pick allergens and we'll hide items that contain them.",
  allergenNote: "This information comes from the shop. If you have a severe allergy, please ask the staff before ordering.",
  hidden: (count) => (count === 1 ? "1 item hidden by your filter" : `${count} items hidden by your filter`),
  showAll: "Show all",
  done: "Done",
  contains: "Contains",
  cartStatus: (count, total) => (count === 0 ? "Your cart is empty" : `${count} items in your cart, total ${total}`),
  chooseOption: "Choose an option",
  step: (now, of) => `Step ${now} of ${of}`,
  back: "Back",
  next: "Next",
  addToCart: "Add to order",
  included: "Included",
  missingChoice: "Please make a choice.",
  notEnough: "Not enough in stock.",
  less: "Fewer",
  more: "More",
  chooseOne: "Choose one",
  optional: "Optional",
  upTo: (max) => `Up to ${max}`,
  chooseN: (count) => `Choose ${count}`,
  between: (min, max) => `Choose ${min} to ${max}`,
  tags: {
    gluten: "Gluten",
    milk: "Milk",
    eggs: "Eggs",
    peanuts: "Peanuts",
    nuts: "Tree nuts",
    sesame: "Sesame",
    soy: "Soy",
    fish: "Fish",
    crustaceans: "Shellfish",
    molluscs: "Molluscs",
    celery: "Celery",
    mustard: "Mustard",
    sulphites: "Sulphites",
    lupin: "Lupin",
    vegan: "Vegan",
    vegetarian: "Vegetarian",
    glutenFree: "Gluten-free",
    spicy: "Spicy",
  },
};

const RU: KioskText = {
  tagline: "Самостоятельный заказ · Цены включают НДС",
  reorder: "Повторить заказ",
  emptyMenu: "Меню пока пустое.",
  from: (price) => `от ${price}`,
  toPay: "К оплате",
  deal: "Акция",
  tapToOrder: "Нажмите, чтобы заказать",
  stillHere: "Вы ещё здесь?",
  keepGoing: "Да, продолжить",
  order: "Ваш заказ",
  alsoLike: "Может быть, ещё",
  notToday: (names) => `Сегодня нет в наличии: ${names}`,
  close: "Закрыть",
  thanks: "Спасибо",
  yourNumber: "Номер вашего заказа",
  weWillCall: "Мы позовём вас, когда он будет готов",
  payment: "Оплата",
  phoneLabel: "Мобильный телефон (необязательно) · чтобы в следующий раз повторить заказ одним нажатием",
  phoneBad: "Номер не похож на мобильный. Исправьте его или оставьте поле пустым.",
  cash: "Наличные",
  card: "Карта",
  club: "Клубная карта",
  payAtCounter: "Подтвердить и оплатить на кассе",
  installments: "Платежи",
  firstThen: (first, rest) => `Первый ${first}, затем ${rest}`,
  waitingTerminal: "Ожидаем терминал…",
  approved: "Одобрено",
  sendToTerminal: "Отправить на терминал",
  terminalMissing: "Терминал не настроен",
  terminalMissingHelp: "Терминал не настроен. Можно оплатить наличными на кассе.",
  terminalAndroid: "Android-терминал",
  terminalPinpad: "Пинпад",
  cannotClose: "Не удалось оформить заказ. Обратитесь, пожалуйста, на кассу.",
  chargedNotSaved: "Оплата прошла, но заказ не сохранился. Обратитесь, пожалуйста, на кассу.",
  payFailed: "Оплата не прошла",
  notReady: "Касса ещё не готова выдавать счета. Обратитесь, пожалуйста, на кассу.",
  returningHelp: "Введите мобильный номер, который вы оставили в прошлом заказе.",
  phone: "Мобильный телефон",
  search: "Найти",
  hello: (name) => `Здравствуйте, ${name}!`,
  helloPlain: "Здравствуйте!",
  lastOrder: "Ваш последний заказ",
  orderAgain: "Заказать снова",
  lastUnavailable: "Позиций из прошлого заказа сегодня нет.",
  noLastOrder: "Мы не нашли прошлый заказ с этим номером.",
  somethingElse: "Заказать что-то другое",
  language: "Язык",
  accessibility: "Доступность",
  accessibilityOn: "Режим доступности включён",
  accessibilityHelp: "Крупный текст, высокий контраст, без анимации, кнопки в нижней части экрана.",
  allergens: "Аллергены",
  allergenTitle: "Что вам не подходит?",
  allergenHelp: "Отметьте аллергены, и мы скроем блюда, в которых они есть.",
  allergenNote: "Информацию предоставило заведение. При сильной аллергии спросите персонал перед заказом.",
  hidden: (count) => `Скрыто по фильтру: ${count}`,
  showAll: "Показать всё",
  done: "Готово",
  contains: "Содержит",
  cartStatus: (count, total) => (count === 0 ? "Корзина пуста" : `В корзине позиций: ${count}, итого ${total}`),
  chooseOption: "Выберите вариант",
  step: (now, of) => `Шаг ${now} из ${of}`,
  back: "Назад",
  next: "Далее",
  addToCart: "Добавить в заказ",
  included: "Включено",
  missingChoice: "Нужно сделать выбор.",
  notEnough: "Недостаточно на складе.",
  less: "Меньше",
  more: "Больше",
  chooseOne: "Выберите одно",
  optional: "Необязательно",
  upTo: (max) => `До ${max}`,
  chooseN: (count) => `Выберите ${count}`,
  between: (min, max) => `Выберите от ${min} до ${max}`,
  tags: {
    gluten: "Глютен",
    milk: "Молоко",
    eggs: "Яйца",
    peanuts: "Арахис",
    nuts: "Орехи",
    sesame: "Кунжут",
    soy: "Соя",
    fish: "Рыба",
    crustaceans: "Ракообразные",
    molluscs: "Моллюски",
    celery: "Сельдерей",
    mustard: "Горчица",
    sulphites: "Сульфиты",
    lupin: "Люпин",
    vegan: "Веганское",
    vegetarian: "Вегетарианское",
    glutenFree: "Без глютена",
    spicy: "Острое",
  },
};

export const KIOSK_TEXT: Record<KioskLang, KioskText> = { he: HE, ar: AR, en: EN, ru: RU };

export function ruleText(group: Pick<ModifierGroup, "min" | "max" | "options">, t: KioskText): string {
  if (group.min === 1 && group.max === 1) return t.chooseOne;
  if (group.min === 0 && group.max >= group.options.length) return t.optional;
  if (group.min === 0) return t.upTo(group.max);
  if (group.min === group.max) return t.chooseN(group.min);
  return t.between(group.min, group.max);
}

/** Sample text for the demo menu, so a fresh install shows the feature. Machine-written. */
const DEMO_LOCALE: Record<string, { hebrew: string; description?: string; i18n: ProductI18n }> = {
  "p-espresso": {
    hebrew: "אספרסו",
    description: "שוט כפול, קלייה בינונית",
    i18n: {
      ar: { name: "إسبريسو", description: "جرعة مزدوجة، تحميص متوسط", terms: { "legacy-extras": "إضافات", shot: "جرعة إضافية", oat: "حليب الشوفان" } },
      en: { name: "Espresso", description: "Double shot, medium roast", terms: { "legacy-extras": "Extras", shot: "Extra shot", oat: "Oat milk" } },
      ru: { name: "Эспрессо", description: "Двойная порция, средняя обжарка", terms: { "legacy-extras": "Добавки", shot: "Дополнительная порция", oat: "Овсяное молоко" } },
    },
  },
  "p-cap": {
    hebrew: "קפוצ׳ינו",
    description: "אספרסו עם חלב מוקצף",
    i18n: {
      ar: { name: "كابتشينو", description: "إسبريسو مع حليب مرغّى", terms: { "legacy-extras": "إضافات", shot: "جرعة إضافية", oat: "حليب الشوفان" } },
      en: { name: "Cappuccino", description: "Espresso with foamed milk", terms: { "legacy-extras": "Extras", shot: "Extra shot", oat: "Oat milk" } },
      ru: { name: "Капучино", description: "Эспрессо со взбитым молоком", terms: { "legacy-extras": "Добавки", shot: "Дополнительная порция", oat: "Овсяное молоко" } },
    },
  },
  "p-cola": {
    hebrew: "קולה 1.5 ל׳",
    i18n: { ar: { name: "كولا 1.5 لتر" }, en: { name: "Cola 1.5 L" }, ru: { name: "Кола 1,5 л" } },
  },
  "p-water": {
    hebrew: "מים מינרליים 1.5 ל׳",
    i18n: { ar: { name: "مياه معدنية 1.5 لتر" }, en: { name: "Mineral water 1.5 L" }, ru: { name: "Минеральная вода 1,5 л" } },
  },
  "p-borek-c": {
    hebrew: "בורקס גבינה",
    description: "בצק עלים במילוי גבינה",
    i18n: {
      ar: { name: "بوريكس بالجبنة", description: "عجينة مورقة محشوة بالجبنة", terms: { "legacy-extras": "إضافات", egg: "بيضة", cheese: "جبنة إضافية" } },
      en: { name: "Cheese bourekas", description: "Puff pastry filled with cheese", terms: { "legacy-extras": "Extras", egg: "Egg", cheese: "Extra cheese" } },
      ru: { name: "Бурекас с сыром", description: "Слоёное тесто с сырной начинкой", terms: { "legacy-extras": "Добавки", egg: "Яйцо", cheese: "Дополнительный сыр" } },
    },
  },
  "p-bread": {
    hebrew: "לחם אחיד",
    i18n: { ar: { name: "خبز عادي" }, en: { name: "Standard bread" }, ru: { name: "Хлеб" } },
  },
  "p-bamba": {
    hebrew: "במבה 80 גרם",
    i18n: { ar: { name: "بامبا 80 غرام" }, en: { name: "Bamba 80 g" }, ru: { name: "Бамба 80 г" } },
  },
  "p-milk": {
    hebrew: "חלב 3% 1 ל׳",
    i18n: { ar: { name: "حليب 3% لتر واحد" }, en: { name: "Milk 3% 1 L" }, ru: { name: "Молоко 3% 1 л" } },
  },
};
