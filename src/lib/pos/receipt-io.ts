import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { receiptPlainText } from "@/components/pos/receipt";
import { documentHeading, documentRef } from "@/lib/pos/invoice";
import { pulseCashDrawer } from "@/lib/pos/drawer";
import {
  printableLines,
  jpegToPdf,
  normalizePrintSettings,
  receiptPrintLines,
  saleHasCash,
  testSale,
  type PrintLine,
  type ReceiptJob,
  type UsbPrinterInfo,
} from "@/lib/pos/printer";
import {
  LEGACY_PRINTER_ID,
  ROLE_LABEL,
  drawerPrinter,
  failureText,
  goesToKitchen,
  kitchenLinesFor,
  kitchenTicketLines,
  printerAddress,
  printersFor,
  zPrintLines,
  type PrinterConfig,
} from "@/lib/pos/printers";
import { devicePrinters, usePrinters } from "@/lib/pos/printer-store";
import {
  hasNetPrint,
  hasUsbPrint,
  isNativeApp,
  listUsbPrintersRaw,
  printReceiptNet,
  printReceiptUsb,
  pulseDrawerNet,
  pulseDrawerUsb,
  requestUsbPermission,
  shareCachedFile,
} from "@/lib/pos/native";
import { pushToast } from "@/components/pos/toasts";
import { currentUser, usePos } from "@/lib/pos/store";
import type { Sale, ZReport } from "@/lib/pos/types";

const started = new Set<string>();
const kitchenStarted = new Set<string>();

type PrintDetail = { id?: string; status?: string; reason?: string };
type DrawerDetail = { id?: string; status?: string };
type UsbDetail = { deviceName?: string; granted?: boolean };

function bridgeDetail<T>(name: string, matches: (detail: T) => boolean, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener(name, onEvent);
      resolve(null);
    }, timeoutMs);
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<T>).detail;
      if (!matches(detail)) return;
      window.clearTimeout(timer);
      window.removeEventListener(name, onEvent);
      resolve(detail);
    };
    window.addEventListener(name, onEvent);
  });
}

export function readUsbPrinters(): UsbPrinterInfo[] {
  if (!hasUsbPrint()) return [];
  try {
    const parsed = JSON.parse(listUsbPrintersRaw() || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const raw = item as Partial<UsbPrinterInfo>;
      if (typeof raw.deviceName !== "string" || !raw.deviceName) return [];
      return [
        {
          name: typeof raw.name === "string" ? raw.name : "",
          deviceName: raw.deviceName,
          vendorId: Number(raw.vendorId) || 0,
          productId: Number(raw.productId) || 0,
          printer: raw.printer === true,
          hasPermission: raw.hasPermission === true,
        },
      ];
    });
  } catch {
    return [];
  }
}

export function askUsbPermission(deviceName: string): Promise<boolean> {
  if (!hasUsbPrint() || !deviceName) return Promise.resolve(false);
  const pending = bridgeDetail<UsbDetail>("liitpos-usb", (detail) => detail?.deviceName === deviceName, 60_000);
  requestUsbPermission(deviceName);
  return pending.then((detail) => detail?.granted === true);
}

type SendResult = { ok: boolean; reason: string };

function jobId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function jobFor(printer: PrinterConfig, lines: PrintLine[], kick: boolean): ReceiptJob {
  return {
    printerName: printer.kind === "usb" ? printer.usbName : "",
    paperMm: printer.paperMm,
    kickDrawer: kick,
    lines,
    ...(printer.kind === "usb" && printer.usbPath ? { usbDevice: printer.usbPath } : {}),
    // Named printers added in the list never fall back to another USB printer.
    ...(printer.kind === "usb" && printer.usbName && printer.id !== LEGACY_PRINTER_ID ? { strictName: true } : {}),
    ...(printer.kind === "network" ? { host: printer.host, port: printer.port } : {}),
  };
}

/** One job to one printer. Never throws; the reason feeds failureText. */
async function sendToPrinter(printer: PrinterConfig, lines: PrintLine[], kick: boolean): Promise<SendResult> {
  const network = printer.kind === "network";
  if (network ? !hasNetPrint() : !hasUsbPrint()) return { ok: false, reason: "browser" };
  const id = jobId("p");
  const pending = bridgeDetail<PrintDetail>("liitpos-print", (detail) => detail?.id === id, network ? 25_000 : 50_000);
  const json = JSON.stringify({ ...jobFor(printer, lines, kick), id });
  if (network) printReceiptNet(json);
  else printReceiptUsb(json);
  const detail = await pending;
  const ok = detail?.status === (network ? "network" : "usb");
  const reason = ok ? "ok" : detail?.reason || "timeout";
  usePrinters.getState().report(printer.id, ok, ok ? "" : failureText(printer, reason));
  return { ok, reason };
}

async function waitForPaint(): Promise<void> {
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(resolve, 40)));
  });
}

function currentPrinters(): PrinterConfig[] {
  return devicePrinters(usePos.getState().settings);
}

/** Staff see print problems at once. The kiosk screen faces customers, so it only records them. */
function warn(text: string, quiet: boolean, retry?: () => void) {
  if (quiet) return;
  pushToast(text, retry ? { actionLabel: "שוב", onAction: retry, ttl: 9000 } : { ttl: 7000 });
}

async function pulseOn(printer: PrinterConfig): Promise<boolean> {
  const network = printer.kind === "network";
  if (network ? !hasNetPrint() : !hasUsbPrint()) return false;
  const id = jobId("d");
  const pending = bridgeDetail<DrawerDetail>("liitpos-drawer", (detail) => detail?.id === id, 20_000);
  const job = jobFor(printer, [], false);
  const json = JSON.stringify({ id, printerName: job.printerName, usbDevice: job.usbDevice, strictName: job.strictName, host: job.host, port: job.port });
  if (network) pulseDrawerNet(json);
  else pulseDrawerUsb(json);
  const detail = await pending;
  return detail?.status === "sent";
}

export async function pulseDrawer(): Promise<"sent" | "unavailable"> {
  const printer = drawerPrinter(currentPrinters());
  if (printer && (await pulseOn(printer))) return "sent";
  return pulseCashDrawer();
}

/**
 * Print one receipt. Tries each printer marked for receipts in order, so a
 * second one is a backup. When none prints, the system print dialog opens.
 */
export async function deliverPrint(given: Sale, options: { kick?: boolean } = {}): Promise<"usb" | "system"> {
  const settings = usePos.getState().settings;
  const kick = options.kick === true && normalizePrintSettings(settings).openDrawer;
  // Use the stored copy, so a second print of the same sale is marked העתק.
  const sale = usePos.getState().sales.find((item) => item.id === given.id) ?? given;
  usePos.getState().queuePrint(sale);
  const printers = currentPrinters();
  const drawer = drawerPrinter(printers);
  const lines = printableLines(sale);
  const failures: string[] = [];
  for (const printer of printersFor("receipt", printers)) {
    const kickHere = kick && drawer?.id === printer.id;
    const result = await sendToPrinter(printer, lines, kickHere);
    if (result.ok) {
      if (kick && !kickHere) await pulseDrawer();
      return "usb";
    }
    if (result.reason !== "browser") failures.push(failureText(printer, result.reason));
  }
  if (failures.length) warn(`${failures[0]} נפתחה הדפסת המערכת.`, sale.channel === "kiosk");
  if (kick) await pulseDrawer();
  await waitForPaint();
  window.print();
  return "system";
}

function categoryLookup(): (productId: string | null) => string | null {
  const byId = new Map(usePos.getState().products.map((product) => [product.id, product.categoryId]));
  return (productId) => (productId ? (byId.get(productId) ?? null) : null);
}

export type KitchenResult = { sent: string[]; failed: string[] };

/**
 * Kitchen tickets for an order that goes to the kitchen screen: one ticket per
 * kitchen printer, with only the lines from that printer's categories.
 * Runs once per sale; `reprint` sends again and marks the ticket.
 */
export async function sendKitchenTickets(given: Sale, options: { reprint?: boolean; only?: string[] } = {}): Promise<KitchenResult> {
  const sale = usePos.getState().sales.find((item) => item.id === given.id) ?? given;
  const result: KitchenResult = { sent: [], failed: [] };
  if (!goesToKitchen(sale)) return result;
  if (!options.reprint) {
    if (kitchenStarted.has(sale.id)) return result;
    kitchenStarted.add(sale.id);
  }
  const categoryOf = categoryLookup();
  const targets = printersFor("kitchen", currentPrinters()).filter((printer) => !options.only || options.only.includes(printer.id));
  const failed: PrinterConfig[] = [];
  const messages: string[] = [];
  await Promise.all(
    targets.map(async (printer) => {
      const lines = kitchenLinesFor(sale, printer, categoryOf);
      if (!lines.length) return;
      const sent = await sendToPrinter(printer, kitchenTicketLines(sale, lines, printer.label, options.reprint === true), false);
      if (sent.ok) result.sent.push(printer.label);
      else {
        failed.push(printer);
        messages.push(failureText(printer, sent.reason));
      }
    }),
  );
  result.failed = failed.map((printer) => printer.label);
  if (failed.length) {
    const ids = failed.map((printer) => printer.id);
    warn(`כרטיס המטבח להזמנה ${sale.number} לא הודפס. ${messages[0]}`, sale.channel === "kiosk", () => {
      void sendKitchenTickets(sale, { reprint: true, only: ids });
    });
  }
  return result;
}

/** Z report to the printers marked for it. False means the caller opens the system print dialog. */
export async function deliverZ(report: ZReport): Promise<boolean> {
  const targets = printersFor("z", currentPrinters());
  if (!targets.length) return false;
  const showExpected = currentUser(usePos.getState())?.role === "manager";
  const lines = zPrintLines(report, showExpected);
  for (const printer of targets) {
    const result = await sendToPrinter(printer, lines, false);
    if (result.ok) return true;
    if (result.reason !== "browser") warn(`${failureText(printer, result.reason)} נפתחה הדפסת המערכת.`, false);
  }
  return false;
}

/** Test page for one printer from settings. The message is ready to show. */
export async function printTestTo(printer: PrinterConfig): Promise<{ ok: boolean; message: string }> {
  const settings = usePos.getState().settings;
  const lines: PrintLine[] = [
    ...receiptPrintLines(testSale(settings), "print").slice(0, 6),
    { text: "", align: "center", size: "sm" },
    { text: printer.label, align: "center", bold: true, size: "lg" },
    { text: printerAddress(printer), align: "center", size: "sm" },
    { text: printer.roles.map((role) => ROLE_LABEL[role]).join(" · ") || "בלי תפקיד", align: "center", size: "sm" },
    { text: `נייר ${printer.paperMm} מ״מ`, align: "center", size: "sm" },
  ];
  const result = await sendToPrinter(printer, lines, false);
  if (result.ok) return { ok: true, message: `דף ניסיון נשלח ל"${printer.label}".` };
  return { ok: false, message: failureText(printer, result.reason) };
}

export async function printTestReceipt(): Promise<"usb" | "system"> {
  return deliverPrint(testSale(usePos.getState().settings), { kick: false });
}

/**
 * After a confirmed payment: log the drawer, print when auto-print is on,
 * kick the drawer on cash, and send kitchen tickets. Runs once per sale.
 */
export function confirmReceipt(sale: Sale): Promise<void> {
  if (started.has(sale.id)) return Promise.resolve();
  started.add(sale.id);
  void sendKitchenTickets(sale);
  const settings = normalizePrintSettings(usePos.getState().settings);
  const cash = saleHasCash(sale);
  if (cash && settings.openDrawer) usePos.getState().openDrawer();
  if (settings.autoPrint) return deliverPrint(sale, { kick: cash && settings.openDrawer }).then(() => undefined);
  if (cash && settings.openDrawer) return pulseDrawer().then(() => undefined);
  return Promise.resolve();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function downloadBytes(bytes: Uint8Array, filename: string, type: string) {
  const copy = new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function renderReceiptJpeg(sale: Sale): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const printLines = receiptPrintLines(sale, "digital");
  const width = 576;
  const pad = 28;
  const rowHeight = (line: PrintLine) => (line.size === "lg" ? 52 : line.size === "sm" ? 34 : 42);
  const height = pad * 2 + printLines.reduce((sum, line) => sum + rowHeight(line), 0);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(height, 120);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1a1a1a";
  let y = pad;
  for (const line of printLines) {
    const size = line.size === "lg" ? 36 : line.size === "sm" ? 22 : 28;
    ctx.font = `${line.bold ? "700" : "400"} ${size}px Rubik, sans-serif`;
    const baseline = y + size;
    if (line.align === "split") {
      const [label, value] = line.text.split("\t");
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.fillText(label ?? "", width - pad, baseline);
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.fillText(value ?? "", pad, baseline);
    } else if (line.align === "center") {
      ctx.direction = "rtl";
      ctx.textAlign = "center";
      ctx.fillText(line.text, width / 2, baseline);
    } else {
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.fillText(line.text, width - pad, baseline);
    }
    y += rowHeight(line);
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("jpeg"))), "image/jpeg", 0.86);
  });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

function cancelled(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /cancel/i.test(message);
}

async function writeCache(name: string, bytes: Uint8Array): Promise<string> {
  await Filesystem.writeFile({
    path: name,
    data: bytesToBase64(bytes),
    directory: Directory.Cache,
  });
  const file = await Filesystem.getUri({ path: name, directory: Directory.Cache });
  return file.uri;
}

export type ShareResult = "shared" | "saved" | "cancelled";

/** Share a receipt image, a one-page PDF, and the plain text. All of it is created on the device. */
export async function shareReceipt(given: Sale): Promise<ShareResult> {
  const sale = usePos.getState().sales.find((item) => item.id === given.id) ?? given;
  const text = receiptPlainText(sale, "digital");
  const title = documentHeading(sale);
  const image = await renderReceiptJpeg(sale);
  usePos.getState().markOriginal(sale.id, "digital");
  const pdf = jpegToPdf(image.bytes, image.width, image.height);
  const fileRef = documentRef(sale);
  const pdfName = `receipt-${fileRef}.pdf`;
  const imageName = `receipt-${fileRef}.jpg`;

  if (isNativeApp()) {
    try {
      const pdfUri = await writeCache(pdfName, pdf);
      const imageUri = await writeCache(imageName, image.bytes);
      await Share.share({
        title,
        text,
        files: [pdfUri, imageUri],
        dialogTitle: "שליחת קבלה",
      });
      return "shared";
    } catch (error) {
      if (cancelled(error)) return "cancelled";
      try {
        shareCachedFile(pdfName, bytesToBase64(pdf), "application/pdf", text, title);
        return "shared";
      } catch (nativeError) {
        if (cancelled(nativeError)) return "cancelled";
      }
    }
  }

  const file = new File([new Uint8Array(pdf)], pdfName, { type: "application/pdf" });
  const imageFile = new File([new Uint8Array(image.bytes)], imageName, { type: "image/jpeg" });
  try {
    if (navigator.canShare?.({ files: [file, imageFile] })) {
      await navigator.share({ title, text, files: [file, imageFile] });
      return "shared";
    }
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title, text, files: [file] });
      return "shared";
    }
    if (navigator.share) {
      await navigator.share({ title, text });
      downloadBytes(pdf, pdfName, "application/pdf");
      return "shared";
    }
  } catch (error) {
    if (cancelled(error)) return "cancelled";
  }
  downloadBytes(pdf, pdfName, "application/pdf");
  downloadBytes(image.bytes, imageName, "image/jpeg");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* the files are already saved */
  }
  return "saved";
}

export function shareStatus(result: ShareResult): string {
  if (result === "shared") return "נשלח";
  if (result === "saved") return "הקבלה נשמרה";
  return "בוטל";
}
