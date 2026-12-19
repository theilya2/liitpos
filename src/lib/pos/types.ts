export const PAYMENT_METHODS = ["cash", "card", "club", "bit", "paybox", "transfer", "voucher"] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TENDER_METHODS = ["cash", "card", "club"] as const;

export type TenderMethod = (typeof TENDER_METHODS)[number];

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "מזומן",
  card: "אשראי",
  club: "כרטיס מועדון",
  bit: "ביט",
  paybox: "פייבוקס",
  transfer: "העברה",
  voucher: "שובר",
};

export type TerminalKind = "android" | "pinpad";

export type TerminalEndpoint = {
  ip: string;
  port: number;
  https: boolean;
};

export type Discount = { kind: "percent" | "amount"; value: number } | null;

export type PromoKind = "bogo" | "bxgy" | "bundle" | "percent" | "amount" | "nth" | "combo" | "threshold";

/** Automatic cart promotion. Missing fields on old registers are filled in on read. */
export type Promo = {
  id: string;
  name: string;
  active: boolean;
  kind: PromoKind;
  stackable: boolean;
  productId: string;
  categoryId: string;
  rewardProductId: string;
  buyQty: number;
  getQty: number;
  bundlePrice: number;
  percent: number;
  amount: number;
  /** Percent off the reward units in buy-X-get-Y. 100 means those units are free. */
  rewardPercent: number;
  /** Products that make up a combo. Empty for every other kind. */
  productIds: string[];
  /** Spend that unlocks a cart-threshold deal. 0 for every other kind. */
  minSpend: number;
  /** 0 is Sunday. Empty means every day. */
  days: number[];
  startTime: string;
  endTime: string;
  startDate: string;
  endDate: string;
};

export type Category = { id: string; name: string };

export type Extra = {
  id: string;
  name: string;
  price: number;
};

/** A size or other sellable version. Each one has its own price, code, and stock. */
export type ProductVariant = {
  id: string;
  name: string;
  price: number;
  sku: string;
  barcode: string;
  stock: number;
  active: boolean;
};

export type ModifierOption = {
  id: string;
  name: string;
  price: number;
};

/** Rules are min/max. Required means min is at least 1. Exactly one is min = max = 1. */
export type ModifierGroup = {
  id: string;
  name: string;
  required: boolean;
  min: number;
  max: number;
  options: ModifierOption[];
};

export type ChosenModifier = {
  groupId: string;
  optionId: string;
  name: string;
  price: number;
};

export type Shelf = "upper" | "lower" | "off";

/** One slot on the top quick shelf. A category slot expands to that category's products. */
export type ShelfRef = { kind: "product" | "category"; id: string };

export type Supplier = { id: string; name: string };

/** Languages the customer kiosk can show. Hebrew is the shop's own language and always on. */
export const KIOSK_LANGS = ["he", "ar", "en", "ru"] as const;

export type KioskLang = (typeof KIOSK_LANGS)[number];

/** Kiosk languages other than Hebrew. Product names in these come from the owner. */
export type ForeignLang = Exclude<KioskLang, "he">;

/** A product's kiosk text in one language. `terms` holds variant, group and option names by id. */
export type ProductText = {
  name?: string;
  description?: string;
  terms?: Record<string, string>;
};

export type ProductI18n = Partial<Record<ForeignLang, ProductText>>;

/** The 14 common food allergens, then diet labels. The owner ticks them per product. */
export const ALLERGEN_TAGS = [
  "gluten",
  "milk",
  "eggs",
  "peanuts",
  "nuts",
  "sesame",
  "soy",
  "fish",
  "crustaceans",
  "molluscs",
  "celery",
  "mustard",
  "sulphites",
  "lupin",
] as const;

export const DIET_TAGS = ["vegan", "vegetarian", "glutenFree", "spicy"] as const;

export type AllergenTag = (typeof ALLERGEN_TAGS)[number];

export type DietTag = (typeof DIET_TAGS)[number];

export type ProductTag = AllergenTag | DietTag;

export type Product = {
  id: string;
  name: string;
  /** Short Hebrew description for the kiosk. Empty on older products. */
  description?: string;
  /** Kiosk text in Arabic, English and Russian. Missing parts fall back to Hebrew. */
  i18n?: ProductI18n;
  /** Allergens and diet labels shown on the kiosk. Empty on older products. */
  tags?: ProductTag[];
  price: number;
  /** What the shop paid. Missing on older products. */
  cost?: number;
  /** Supplier from the shared list. Empty when none is set. */
  supplierId?: string;
  categoryId: string;
  sku: string;
  /** Extra scan code. Older products leave this empty and keep using `sku`. */
  barcode?: string;
  favorite: boolean;
  active: boolean;
  image: string | null;
  trackStock: boolean;
  stock: number;
  lowStock: number;
  /** Which equal shelf on the sale screen. `off` keeps it out of the register grid. */
  shelf: Shelf;
  /** Shown on the customer kiosk. */
  kiosk: boolean;
  extras: Extra[];
  /** Empty on older products. When present, the register sells these instead of the parent price. */
  variants?: ProductVariant[];
  /** Empty on older products. Extras stay as one optional group until a group is saved. */
  modifierGroups?: ModifierGroup[];
  /** When the name, price, or other details last changed. Stock moves do not bump this. */
  updatedAt?: string;
};

export type CartLine = {
  key: string;
  productId: string | null;
  variantId?: string | null;
  sku?: string;
  name: string;
  unitPrice: number;
  qty: number;
  modifiers?: ChosenModifier[];
};

export type HeldOrder = {
  id: string;
  createdAt: string;
  lines: CartLine[];
  discount: Discount;
};

export type BusinessSnapshot = {
  businessName: string;
  ownerName: string;
  taxId: string;
  address: string;
  phone: string;
  receiptFooter: string;
};

export type InvoiceType = "tax-invoice-receipt" | "tax-credit-invoice";

/** Buyer on a tax invoice. Optional for a retail sale; a business customer gives name and ח.פ. / עוסק number. */
export type InvoiceCustomer = {
  name: string;
  /** ח.פ., עוסק מורשה or ת.ז., digits only. Empty when not given. */
  taxId: string;
  address: string;
};

/**
 * The tax document a sale was issued as. Missing on sales from before tax
 * invoices and on sales from a device that is not a paired register.
 */
export type SaleInvoice = {
  type: InvoiceType;
  /** Numbering series. It is the register number, unique per business. */
  series: number;
  /** Running number inside the series. Never reused, never reset. */
  seq: number;
  /** Printed number, series-seq, for example "2-000145". */
  no: string;
  customer?: InvoiceCustomer;
  /** מספר הקצאה from חשבוניות ישראל, when one was given. */
  allocationNo?: string;
  /** On a credit invoice, the tax invoice it credits. */
  creditOfNo?: string;
};

export type SaleLine = {
  productId: string | null;
  variantId?: string | null;
  sku?: string;
  name: string;
  unitPrice: number;
  qty: number;
  lineTotal: number;
  modifiers?: ChosenModifier[];
  /** On a credit note, the line index in the original sale. */
  sourceIndex?: number;
};

export type TenderLine = {
  method: PaymentMethod;
  /** Amount applied to the bill. Cash change is not included. */
  amount: number;
  /** What the customer handed over. Equals `amount` except for cash. */
  tendered: number;
  change: number;
  /** Cash rounding on this slice. Zero for every other method. */
  rounding: number;
  payments?: number;
  terminal?: TerminalKind | null;
  authCode?: string;
  cardLast4?: string;
  cardBrand?: string;
  voucherCode?: string;
};

export type Sale = {
  id: string;
  number: number;
  createdAt: string;
  lines: SaleLine[];
  discountAmount: number;
  /** "הנחה 10%" or "הנחה ₪5". Missing on sales from before the labeled line. */
  discountLabel?: string;
  /** Automatic promotion taken off before the manual discount. Missing on older sales. */
  promoAmount?: number;
  promoLabel?: string;
  /** One row per promotion that applied. Missing on older sales, which keep the single label. */
  promoHits?: { id: string; name: string; amount: number }[];
  total: number;
  vatRate: number;
  vatAmount: number;
  net: number;
  method: PaymentMethod;
  /** One entry per payment. Older sales only have `method` and are migrated on read. */
  tenders?: TenderLine[];
  /** `credit` is a תעודת זיכוי. Missing means a normal sale. */
  kind?: "sale" | "credit";
  creditOfId?: string | null;
  creditOfNumber?: number | null;
  amountDue: number;
  rounding: number;
  tendered: number;
  change: number;
  voided: boolean;
  zId: string | null;
  cashierName: string;
  business: BusinessSnapshot;
  payments?: number;
  terminal?: TerminalKind | null;
  authCode?: string;
  cardLast4?: string;
  cardBrand?: string;
  channel?: "register" | "kiosk";
  /** Register that made the sale. Missing on sales from before numbered registers. */
  registerNo?: number;
  registerName?: string;
  /**
   * Preparation flow. Kiosk orders start at "new"; register orders only when
   * the owner sends them to the kitchen too. Null means nothing to prepare.
   */
  kioskStatus?: PrepStatus | null;
  /** When the order reached its current preparation status. */
  prepAt?: string;
  /** Mobile the customer typed at the kiosk, E.164. Used for "order again". */
  customerPhone?: string;
  /** Unguessable id for the public receipt page. Missing on sales from before SMS links. */
  publicToken?: string;
  /** Tax document number and buyer. See SaleInvoice. */
  invoice?: SaleInvoice;
  /** How the original (מקור) was handed over. Every later copy is marked העתק. Missing until then. */
  originalBy?: "print" | "digital";
};

export type PrepStatus = "new" | "preparing" | "ready" | "done";

export type Settings = BusinessSnapshot & {
  vatRate: number;
  openingFloat: number;
  /** 6-digit code typed at the register before the staff list. */
  code: string;
  androidTerminal: TerminalEndpoint;
  pinpad: TerminalEndpoint;
  /** JPEG data URL uploaded from the control panel. Null until the owner adds one. */
  logo: string | null;
  /** Print a receipt as soon as a payment is confirmed. Older registers default this to on. */
  autoPrint: boolean;
  /** Thermal roll width in millimetres. */
  paperWidth: 58 | 80;
  /** USB product name to print to. "Default" is the usual thermal printer. */
  printerName: string;
  /** Kick the cash drawer when a payment includes cash. */
  openDrawer: boolean;
  /** Seconds of quiet before the kiosk asks if anyone is still there. */
  kioskIdleSec?: number;
  /** Countdown after that question, then the cart is cleared. */
  kioskWarnSec?: number;
  /** Pin the Android app so a customer cannot leave it. */
  kioskLock?: boolean;
  kioskSlides?: KioskSlide[];
  /** Languages offered on the kiosk. Hebrew is always first. Missing means all four. */
  kioskLangs?: KioskLang[];
  upsellRules?: UpsellRule[];
  /** Register sales also go to the kitchen screen, not only kiosk orders. */
  kitchenAll?: boolean;
  /** Customers can order from their phone and pay at pickup. */
  ordering?: boolean;
  /** Secret part of the public order link. Empty until ordering is first turned on. */
  orderToken?: string;
  /** Automatic promotions. Missing on registers that have not set any. */
  promos?: Promo[];
  /** Ordered top shelf. Missing means products still use their own shelf flag. */
  topShelf?: ShelfRef[];
  /**
   * How a finished sale asks for the receipt.
   * Missing on older registers: they keep printing when autoPrint is on.
   */
  receiptDelivery?: ReceiptDelivery;
  /** Customer-facing second screen. Missing means on, and it stays quiet without a second display. */
  customerScreen?: boolean;
  /**
   * Network printers shared by every register and kiosk of the business.
   * USB printers stay on the device they are plugged into. Missing means none.
   */
  printers?: PrinterConfig[];
  /** Idle slideshow for the customer screen. Configured in Back Office. */
  customerSlides?: KioskSlide[];
};

export type ReceiptDelivery = "print" | "ask" | "digital";

export type PrinterRole = "receipt" | "kitchen" | "z";
export type PrinterKind = "usb" | "network";

/** One printer. See src/lib/pos/printers.ts. */
export type PrinterConfig = {
  id: string;
  /** Shown in settings and in error messages, for example "קבלות" or "מטבח". */
  label: string;
  kind: PrinterKind;
  /** USB product name. Empty means the first USB printer found. */
  usbName: string;
  /** USB device path picked in settings. Preferred while it stays plugged in the same port. */
  usbPath: string;
  /** Network printers: IPv4 address or host name, and the raw port (usually 9100). */
  host: string;
  port: number;
  paperMm: 58 | 80;
  roles: PrinterRole[];
  /** Kitchen tickets: only lines from these categories. Empty means every category. */
  categories: string[];
  /** The cash drawer cable goes into this printer. */
  drawer: boolean;
  /** Set on the merged list only: the printer comes from the business, not this device. */
  shared?: boolean;
};

export type PunchKind = "in" | "out" | "break-start" | "break-end";

export type PunchEdit = {
  at: string;
  byId: string;
  byName: string;
  why: string;
  previousAt: string;
};

/** One clock event. Corrections keep `originalAt` and append `edits`. */
export type TimePunch = {
  id: string;
  staffId: string;
  staffName: string;
  kind: PunchKind;
  at: string;
  originalAt: string;
  registerNo: number | null;
  registerName: string;
  storeId: string;
  voided: boolean;
  edits: PunchEdit[];
  /** Set when a manager added a punch that the employee never made. */
  added?: { at: string; byId: string; byName: string; why: string };
};

export type StoreCreditRedemption = {
  at: string;
  amount: number;
  saleId: string;
  saleNumber: number;
  registerNo: number | null;
};

/** Store credit issued from a voucher refund. The short `number` is what a scanner reads. */
export type StoreCredit = {
  id: string;
  number: string;
  token: string;
  issuedAt: string;
  expiresAt: string;
  original: number;
  balance: number;
  saleId: string;
  saleNumber: number;
  voided: boolean;
  redemptions: StoreCreditRedemption[];
  registerNo: number | null;
  registerName: string;
  businessName: string;
};

export type KioskSlide = {
  id: string;
  image: string;
  caption: string;
};

export type UpsellRule = {
  id: string;
  productId: string;
  categoryId: string;
  suggestIds: string[];
};

export type ClubMember = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  note: string;
  active: boolean;
  updatedAt?: string;
};

export type StockReason = "sale" | "void" | "refund" | "receive" | "count" | "waste";

export type StockMove = {
  id: string;
  at: string;
  productId: string;
  variantId?: string | null;
  productName: string;
  qty: number;
  stockAfter: number;
  reason: StockReason;
  note: string;
  by: string;
};

export type DrawerOpen = {
  id: string;
  at: string;
  by: string;
};

/** Cash put into the drawer or taken out, apart from a sale. */
export type CashMove = {
  id: string;
  at: string;
  direction: "in" | "out";
  amount: number;
  reason: string;
  by: string;
  employeeId: string;
  /** Set when the shift Z closes, so the next shift starts clean. */
  zId: string | null;
};

export type ZReport = {
  id: string;
  number: number;
  closedAt: string;
  closedBy: string;
  storeName: string;
  /** Register that closed the shift. Missing on older reports. */
  registerNo?: number;
  registerName?: string;
  from: string;
  to: string;
  salesCount: number;
  voidCount: number;
  turnover: number;
  vat: number;
  net: number;
  byMethod: { method: PaymentMethod; total: number; sales?: number; refunds?: number }[];
  /** Present on reports closed after credit notes existed. Turnover is already net of these. */
  creditCount?: number;
  creditTotal?: number;
  grossTurnover?: number;
  cashRefunds?: number;
  openingFloat: number;
  cashTaken: number;
  cashExpected: number;
  cashCounted: number;
  variance: number;
  /** Pay-ins during the shift. Missing on reports from before cash moves. */
  paidIn?: number;
  /** Pay-outs during the shift. */
  paidOut?: number;
  /** Promotions given on the sales in this report. Older reports omit it. */
  promoTotal?: number;
  /** Same promotions, one line per name. Older reports omit it. */
  promoLines?: { name: string; amount: number }[];
  /** Manual percent and shekel discounts, one line per label. Older reports omit it. */
  discountTotal?: number;
  discountLines?: { name: string; amount: number }[];
  leftInDrawer: number;
  drawerOpens: number;
  /** Z number inside this register's own series. Missing on older reports and on unpaired devices. */
  zSeq?: number;
  /** Running total of all sales this register ever closed, including this Z. Never goes down. */
  grandSales?: number;
  /** Running total of all credits this register ever closed, including this Z. */
  grandCredits?: number;
  /** First and last tax invoice numbers in this Z. */
  firstDocNo?: string;
  lastDocNo?: string;
  /** First and last credit invoice numbers in this Z. */
  firstCreditNo?: string;
  lastCreditNo?: string;
};

export type Branch = {
  id: string;
  categories: Category[];
  products: Product[];
  cart: CartLine[];
  discount: Discount;
  held: HeldOrder[];
  sales: Sale[];
  nextReceipt: number;
  /** Next תעודת זיכוי number. Older registers default this to 1. */
  nextCredit: number;
  settings: Settings;
  zReports: ZReport[];
  nextZ: number;
  stockMoves: StockMove[];
  drawerOpens: DrawerOpen[];
  /** Pay-ins and pay-outs. Older registers load this as an empty list. */
  cashMoves: CashMove[];
  members: ClubMember[];
  /** Shared supplier list. Older registers load this as an empty list. */
  suppliers: Supplier[];
  /** Clock punches. Older registers load this as an empty list. */
  punches: TimePunch[];
  /** Store-credit notes. Older registers load this as an empty list. */
  credits: StoreCredit[];
  /** Orders from the customer phone page. Older registers load this as an empty list. */
  preorders?: PreOrder[];
};

export type PreOrderStatus = "new" | "accepted" | "ready" | "done" | "rejected";

/** An order a customer placed from their phone, paid at pickup. */
export type PreOrder = {
  id: string;
  /** Short number for the customer and the pickup board, 1-999. */
  number: number;
  createdAt: string;
  name: string;
  /** E.164 mobile. */
  phone: string;
  note: string;
  /** "HH:MM" for a pickup time, empty for as soon as possible. */
  pickupAt: string;
  lines: SaleLine[];
  total: number;
  status: PreOrderStatus;
  statusAt: string;
};

export type Role = "cashier" | "shift" | "manager";

export const ROLE_LABEL: Record<Role, string> = {
  cashier: "קופאי",
  shift: "אחראי משמרת",
  manager: "מנהל",
};

export type StaffUser = {
  id: string;
  name: string;
  pin: string;
  role: Role;
  active: boolean;
  storeIds: string[];
};

export const STOCK_REASON_LABEL: Record<StockReason, string> = {
  sale: "מכירה",
  void: "ביטול",
  refund: "החזרה",
  receive: "קבלת סחורה",
  count: "ספירה",
  waste: "פחת",
};
