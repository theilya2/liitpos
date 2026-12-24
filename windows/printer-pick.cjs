const VIRTUAL = /print to pdf|\bpdf\b|xps|onenote|\bfax\b|anydesk|teamviewer|remote desktop/i;
const RECEIPT =
  /thermal|receipt|\bpos\b|pos[-_ ]?\d|esc[-_/ ]?pos|\b(58|80) ?mm|xprinter|\bxp-?[a-z]?\d|epson tm|\btm-?[tmu]\d|\btsp ?\d|star tsp|bixolon|\bsrp-|citizen ct|rongta|\bzj-|sam4s|sewoo|\bhprt|gprinter|\bgp-|posiflex|munbyn|sunmi|\bbtp-?[a-z]?\d|posprn/i;

function isVirtual(printer) {
  return VIRTUAL.test(printer.name) || VIRTUAL.test(printer.driver) || /^(portprompt|nul|file):?/i.test(printer.port);
}

/** Raw receipt bytes on an office printer come out as pages of garbage, so only these are picked automatically. */
function looksLikeReceipt(printer) {
  return !isVirtual(printer) && (RECEIPT.test(printer.name) || RECEIPT.test(printer.driver));
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The label the settings screen stores as the device path. */
function pathOf(printer) {
  return `${printer.port || "Windows"} · ${printer.name}`;
}

/** An explicit choice by name or path, else the first connected receipt printer. Null means none. */
function choosePrinter(printers, { printerName = "", usbDevice = "", strictName = false } = {}) {
  const usable = printers.filter((printer) => !isVirtual(printer));
  const named = printerName.trim() ? usable.find((printer) => same(printer.name, printerName)) : undefined;
  if (named || strictName) return named ?? null;
  const byPath = usbDevice ? usable.find((printer) => pathOf(printer) === usbDevice) : undefined;
  if (byPath) return byPath;
  const receipt = usable.filter(looksLikeReceipt);
  return receipt.find((printer) => !printer.offline) ?? receipt[0] ?? null;
}

module.exports = { choosePrinter, isVirtual, looksLikeReceipt, pathOf };
