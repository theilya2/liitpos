const koffi = require("koffi");
const { choosePrinter, isVirtual, looksLikeReceipt, pathOf } = require("./printer-pick.cjs");

const lib = koffi.load("winspool.drv");
const PRINTER_INFO_2 = koffi.struct("PRINTER_INFO_2W", {
  pServerName: "str16", pPrinterName: "str16", pShareName: "str16", pPortName: "str16", pDriverName: "str16",
  pComment: "str16", pLocation: "str16", pDevMode: "void *", pSepFile: "str16", pPrintProcessor: "str16",
  pDatatype: "str16", pParameters: "str16", pSecurityDescriptor: "void *", Attributes: "uint32_t", Priority: "uint32_t",
  DefaultPriority: "uint32_t", StartTime: "uint32_t", UntilTime: "uint32_t", Status: "uint32_t", cJobs: "uint32_t", AveragePPM: "uint32_t",
});
const PRINTER_INFO_4 = koffi.struct("PRINTER_INFO_4W", { pPrinterName: "str16", pServerName: "str16", Attributes: "uint32_t" });
koffi.struct("DOC_INFO_1W", { pDocName: "str16", pOutputFile: "str16", pDatatype: "str16" });

const EnumPrinters = lib.func("bool __stdcall EnumPrintersW(uint32_t flags, str16 name, uint32_t level, void *out, uint32_t size, _Out_ uint32_t *needed, _Out_ uint32_t *count)");
const OpenPrinter = lib.func("bool __stdcall OpenPrinterW(str16 name, _Out_ void **handle, void *defaults)");
const ClosePrinter = lib.func("bool __stdcall ClosePrinter(void *handle)");
const StartDoc = lib.func("uint32_t __stdcall StartDocPrinterW(void *handle, uint32_t level, DOC_INFO_1W *info)");
const EndDoc = lib.func("bool __stdcall EndDocPrinter(void *handle)");
const StartPage = lib.func("bool __stdcall StartPagePrinter(void *handle)");
const EndPage = lib.func("bool __stdcall EndPagePrinter(void *handle)");
const WritePrinter = lib.func("bool __stdcall WritePrinter(void *handle, void *data, uint32_t size, _Out_ uint32_t *written)");
const GetJob = lib.func("bool __stdcall GetJobW(void *handle, uint32_t job, uint32_t level, void *out, uint32_t size, _Out_ uint32_t *needed)");
const SetJob = lib.func("bool __stdcall SetJobW(void *handle, uint32_t job, uint32_t level, void *info, uint32_t command)");

const ENUM_LOCAL = 2;
const ENUM_CONNECTIONS = 4;
const WORK_OFFLINE = 0x400;
// error, jam, paper out, manual feed, offline, not available, needs attention, door open
const PRINTER_BAD = 0x2 | 0x8 | 0x10 | 0x80 | 0x1000 | 0x100000 | 0x400000;
// error, offline, paper out, blocked, needs attention
const JOB_BAD = 0x2 | 0x20 | 0x40 | 0x200 | 0x400;
const JOB_PRINTED = 0x80 | 0x1000;
const JOB_DELETE = 5;
const JOB_STATUS_OFFSET = 56;

/** Run a blocking spooler call off the main thread. */
function call(fn, ...args) {
  return new Promise((resolve, reject) => fn.async(...args, (error, result) => (error ? reject(error) : resolve(result))));
}

function enumerate(flags, level, type) {
  const needed = [0];
  const count = [0];
  EnumPrinters(flags, null, level, null, 0, needed, count);
  if (!needed[0]) return [];
  const buffer = Buffer.alloc(needed[0]);
  if (!EnumPrinters(flags, null, level, buffer, buffer.length, needed, count)) return [];
  return koffi.decode(buffer, koffi.array(type, count[0]));
}

function listPrinters() {
  const local = enumerate(ENUM_LOCAL, 2, PRINTER_INFO_2).map((item) => ({
    name: item.pPrinterName ?? "",
    port: item.pPortName ?? "",
    driver: item.pDriverName ?? "",
    offline: (item.Attributes & WORK_OFFLINE) !== 0 || (item.Status & PRINTER_BAD) !== 0,
  }));
  const shared = enumerate(ENUM_CONNECTIONS, 4, PRINTER_INFO_4).map((item) => ({ name: item.pPrinterName ?? "", port: "", driver: "", offline: false }));
  const seen = new Set(local.map((item) => item.name));
  return [...local, ...shared.filter((item) => !seen.has(item.name))].filter((item) => item.name);
}

/** Shape of listUsbPrinters() in the Android bridge. Windows needs no USB permission. */
function printersForPage() {
  return listPrinters()
    .filter((printer) => !isVirtual(printer))
    .map((printer) => ({ name: printer.name, deviceName: pathOf(printer), vendorId: 0, productId: 0, printer: looksLikeReceipt(printer), hasPermission: true }));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function jobStatus(handle, job) {
  const needed = [0];
  await call(GetJob, handle, job, 1, null, 0, needed);
  if (!needed[0]) return null;
  const buffer = Buffer.alloc(needed[0]);
  if (!(await call(GetJob, handle, job, 1, buffer, buffer.length, needed))) return null;
  return buffer.readUInt32LE(JOB_STATUS_OFFSET);
}

async function writeRaw(name, payload) {
  const out = [null];
  if (!(await call(OpenPrinter, name, out, null)) || !out[0]) return "no-printer";
  const handle = out[0];
  let job = 0;
  try {
    job = await call(StartDoc, handle, 1, { pDocName: "Liitpos", pOutputFile: null, pDatatype: "RAW" });
    if (!job) return "write-failed";
    let ok = await call(StartPage, handle);
    for (let offset = 0; ok && offset < payload.length; ) {
      const part = payload.subarray(offset, offset + 16384);
      const written = [0];
      ok = (await call(WritePrinter, handle, part, part.length, written)) && written[0] > 0;
      offset += written[0];
    }
    await call(EndPage, handle);
    await call(EndDoc, handle);
    if (!ok) {
      await call(SetJob, handle, job, 0, null, JOB_DELETE);
      return "write-failed";
    }
    // The spooler accepts jobs for a printer that is off. Watch the job, and take a stuck one
    // back so it does not come out hours later next to a second copy.
    for (let turn = 0; turn < 16; turn += 1) {
      const status = await jobStatus(handle, job);
      if (status === null || status & JOB_PRINTED) return "ok";
      if (status & JOB_BAD) {
        await call(SetJob, handle, job, 0, null, JOB_DELETE);
        return "write-failed";
      }
      await wait(250);
    }
    return "ok";
  } finally {
    await call(ClosePrinter, handle);
  }
}

let queue = Promise.resolve();

/** "ok", "no-printer" or "write-failed". One job at a time. */
function sendToWindowsPrinter(target, payload) {
  const job = queue.then(async () => {
    const printer = choosePrinter(listPrinters(), target);
    if (!printer) return "no-printer";
    if (printer.offline) return "write-failed";
    return writeRaw(printer.name, payload);
  });
  queue = job.catch(() => undefined);
  return job;
}

module.exports = { listPrinters, printersForPage, sendToWindowsPrinter };
