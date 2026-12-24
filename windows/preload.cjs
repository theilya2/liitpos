const { contextBridge, ipcRenderer } = require("electron");

const ask = (name, ...args) => ipcRenderer.sendSync("liitpos:sync", name, args);
const tell = (name, ...args) => ipcRenderer.send("liitpos:run", name, args);

function emit(event, detail) {
  window.dispatchEvent(new CustomEvent(event, { detail }));
}
ipcRenderer.on("liitpos:event", (_event, name, detail) => emit(name, detail));

function textSize(width, line) {
  const scale = width >= 576 ? 1.15 : 1;
  const sizes = { xl: 44, lg: 28, sm: 18 };
  return (sizes[line?.size] ?? 22) * scale;
}

/** Draws the lines like ReceiptBitmap.java. Printers have no Hebrew font, so they get dots. */
function raster(job) {
  const width = job.paperMm === 58 ? 384 : 576;
  const pad = 12;
  const lines = (Array.isArray(job.lines) ? job.lines : []).slice(0, 80);
  const canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d", { willReadFrequently: true });
  const font = (line) => `${line.bold ? "700" : "400"} ${textSize(width, line)}px Arial, sans-serif`;
  let y = pad;
  const rows = lines.map((line) => {
    const raw = String(line?.text ?? "");
    const text = raw.length > 90 ? `${raw.slice(0, 89)}…` : raw;
    const top = y;
    if (!text.trim()) {
      y += 10;
      return null;
    }
    ctx.font = font(line);
    const box = ctx.measureText(text);
    y += box.fontBoundingBoxAscent + box.fontBoundingBoxDescent + 4;
    return { line, text, baseline: top + box.fontBoundingBoxAscent };
  });
  const height = Math.max(32, Math.ceil(y + pad));
  canvas.width = width;
  canvas.height = height;
  ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#000";
  const draw = (text, x, baseline, align, direction, max) => {
    ctx.textAlign = align;
    ctx.direction = direction;
    ctx.fillText(text, x, baseline, max);
  };
  for (const row of rows) {
    if (!row) continue;
    const { line, text, baseline } = row;
    ctx.font = font(line);
    const tab = text.indexOf("\t");
    if (line.align === "split" && tab >= 0) {
      const value = text.slice(tab + 1);
      const used = ctx.measureText(value).width;
      draw(text.slice(0, tab), width - pad, baseline, "right", "rtl", Math.max(60, width - pad * 3 - used));
      draw(value, pad, baseline, "left", "rtl");
    } else if (line.align === "center") draw(text, width / 2, baseline, "center", "rtl", width - pad * 2);
    else draw(text, width - pad, baseline, "right", "rtl", width - pad * 2);
  }
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const bits = new Uint8Array((width / 8) * height);
  for (let index = 0, at = 0; index < width * height; index += 1, at += 4) {
    if (pixels[at] + pixels[at + 1] + pixels[at + 2] < 520) bits[index >> 3] |= 0x80 >> (index & 7);
  }
  return { width, height, bits };
}

function print(kind, json) {
  let job = {};
  try {
    job = JSON.parse(json || "{}");
    const target = { printerName: job.printerName, usbDevice: job.usbDevice, strictName: job.strictName === true, host: job.host, port: job.port };
    tell("print", { id: String(job.id ?? ""), kind, target, image: { ...raster(job), kick: job.kickDrawer === true } });
  } catch {
    window.setTimeout(() => emit("liitpos-print", { id: job.id ?? "", status: "fallback", reason: "error" }), 0);
  }
}

function pulse(kind, json) {
  const job = JSON.parse(json || "{}");
  tell("pulse", { id: String(job.id ?? ""), kind, target: { printerName: job.printerName, usbDevice: job.usbDevice, strictName: job.strictName === true, host: job.host, port: job.port } });
}

/** Same surface as the Bridge class in MainActivity.java. printReceipt is left out: window.print works here. */
contextBridge.exposeInMainWorld("LiitposNative", {
  getCloudUrl: () => ask("get", "cloud"),
  setCloudUrl: (url) => void ask("set", "cloud", url),
  getSessionToken: () => ask("get", "token"),
  setSessionToken: (token) => void ask("set", "token", token),
  getDeviceId: () => ask("deviceId"),
  setDeviceId: () => undefined,
  isDeviceOwner: () => false,
  getHardwareSerial: () => "",
  getAndroidId: () => ask("machineId"),
  getDeviceModel: () => ask("model"),
  getVersionCode: () => ask("versionCode"),
  getVersionName: () => ask("versionName"),
  openExternal: (url) => tell("openExternal", String(url)),
  listUsbPrinters: () => ask("printers"),
  printReceiptUsb: (json) => print("usb", json),
  pulseDrawerUsb: (json) => pulse("usb", json),
  requestUsbPermission: (deviceName) => window.setTimeout(() => emit("liitpos-usb", { deviceName, granted: true }), 0),
  printReceiptNet: (json) => print("network", json),
  pulseDrawerNet: (json) => pulse("network", json),
  shareCachedFile: (name, base64) => tell("saveFile", { name: String(name), base64: String(base64) }),
  sendSms: (number, body) => tell("openExternal", `sms:${String(number)}?body=${encodeURIComponent(String(body))}`),
  setLockTask: (enabled) => tell("kiosk", enabled === true),
  // Updates arrive in a later version. Until then no update is offered.
  lastUpdateEvent: () => "",
  checkUpdate: () => "",
});
