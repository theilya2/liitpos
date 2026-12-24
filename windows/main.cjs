const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, screen, session, shell } = require("electron");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { PULSE, receiptBytes } = require("./escpos.cjs");
const { sendToNetwork } = require("./network-printer.cjs");
const { printersForPage, sendToWindowsPrinter } = require("./windows-printer.cjs");
const { Store } = require("./store.cjs");

// The server already accepts this origin (NATIVE_ORIGINS in http.server.ts), and unlike https
// it may call a card terminal on the shop network over plain http.
const ORIGIN = "capacitor://localhost";
const WWW = path.join(__dirname, "www");
// The demo register never talks to a server, so practice sales cannot reach a real business.
const TRIAL = require("./package.json").liitposTrial === true || process.env.LIITPOS_TRIAL === "1";
const TRIAL_CLOUD = "https://preview.invalid";
const EXTERNAL = new Set(["https:", "http:", "mailto:", "tel:", "sms:", "whatsapp:"]);

if (process.env.LIITPOS_DATA_DIR) app.setPath("userData", path.resolve(process.env.LIITPOS_DATA_DIR));
app.setAppUserModelId(TRIAL ? "com.liitpos.windows.trial" : "com.liitpos.windows");
protocol.registerSchemesAsPrivileged([
  { scheme: "capacitor", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

/** @type {BrowserWindow | null} */
let win = null;
let store;
let leaving = false;

function serve(request) {
  const url = new URL(request.url);
  if (url.host !== "localhost") return new Response("", { status: 404 });
  const wanted = path.normalize(path.join(WWW, decodeURIComponent(url.pathname)));
  const inside = wanted === WWW || wanted.startsWith(WWW + path.sep);
  if (!inside) return new Response("", { status: 404 });
  const isFile = fs.existsSync(wanted) && fs.statSync(wanted).isFile();
  if (isFile) return net.fetch(pathToFileURL(wanted).toString());
  // A missing asset or a server call must fail, a page address opens the app shell.
  if (path.extname(wanted) || url.pathname.startsWith("/api/")) return new Response("", { status: 404 });
  return net.fetch(pathToFileURL(path.join(WWW, "index.html")).toString());
}

function openExternal(raw) {
  try {
    const url = new URL(raw);
    if (EXTERNAL.has(url.protocol)) void shell.openExternal(url.toString()).catch(() => undefined);
  } catch {
    /* not an address */
  }
}

let machineId = "";
function readMachineId() {
  if (machineId) return machineId;
  machineId = store.get("machineId");
  if (machineId) return machineId;
  try {
    const reg = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
    const text = execFileSync(reg, ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    const guid = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(text)?.[1] ?? "";
    if (guid) machineId = `windows-${guid.toLowerCase()}`;
  } catch {
    /* the page falls back to a stored random id */
  }
  if (machineId) store.set("machineId", machineId);
  return machineId;
}

const versionCode = () => Number(app.getVersion().split(".")[2]) || 0;

const answers = {
  get: (key) => (key === "cloud" && TRIAL ? TRIAL_CLOUD : ["cloud", "token"].includes(key) ? store.get(key) : ""),
  set: (key, value) => {
    if (["cloud", "token"].includes(key)) store.set(key, value);
    return "";
  },
  deviceId: () => {
    if (!store.get("deviceId")) store.set("deviceId", randomUUID());
    return store.get("deviceId");
  },
  machineId: readMachineId,
  model: () => `Windows ${os.release()} ${os.hostname()}`.slice(0, 80),
  versionCode,
  versionName: () => `${app.getVersion()}-windows`,
  printers: () => JSON.stringify(printersForPage()),
};

function emit(name, detail) {
  if (win && !win.isDestroyed()) win.webContents.send("liitpos:event", name, detail);
}

function send(kind, target, payload) {
  if (kind === "network") return sendToNetwork(String(target.host ?? "").trim(), Number(target.port ?? 9100), payload);
  return sendToWindowsPrinter(
    { printerName: String(target.printerName ?? ""), usbDevice: String(target.usbDevice ?? ""), strictName: target.strictName === true },
    payload,
  );
}

const actions = {
  openExternal,
  async print({ id, kind, target, image }) {
    let reason = "error";
    try {
      reason = await send(kind, target, receiptBytes(image));
    } catch (error) {
      console.error("print failed", error);
    }
    emit("liitpos-print", { id, status: reason === "ok" ? kind : "fallback", reason });
  },
  async pulse({ id, kind, target }) {
    let reason = "error";
    try {
      reason = await send(kind, target, PULSE);
    } catch (error) {
      console.error("drawer failed", error);
    }
    emit("liitpos-drawer", { id, status: reason === "ok" ? "sent" : "unavailable" });
  },
  saveFile({ name, base64 }) {
    const parsed = path.parse(path.basename(name).replace(/[<>:"/\\|?*]/g, "_") || "liitpos");
    const folder = app.getPath("downloads");
    let file = path.join(folder, parsed.base);
    for (let copy = 1; fs.existsSync(file); copy += 1) file = path.join(folder, `${parsed.name} (${copy})${parsed.ext}`);
    fs.writeFileSync(file, Buffer.from(base64, "base64"));
    shell.showItemInFolder(file);
  },
  kiosk(enabled) {
    if (!win) return;
    win.setKiosk(enabled);
    if (!enabled) win.setFullScreen(store.get("windowed") !== "1");
  },
};

const fromApp = (event) => event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true;

ipcMain.on("liitpos:sync", (event, name, args) => {
  let result = "";
  try {
    if (fromApp(event) && Object.hasOwn(answers, name)) result = answers[name](...args);
  } catch (error) {
    console.error(name, error);
  }
  event.returnValue = result;
});

ipcMain.on("liitpos:run", (event, name, args) => {
  if (!fromApp(event) || !Object.hasOwn(actions, name)) return;
  Promise.resolve()
    .then(() => actions[name](...args))
    .catch((error) => console.error(name, error));
});

function openWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, width),
    height: Math.min(800, height),
    minWidth: 380,
    minHeight: 560,
    title: "Liitpos",
    show: false,
    fullscreen: store.get("windowed") !== "1",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  win.once("ready-to-show", () => win?.show());
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.key !== "F11" || !win || win.isKiosk()) return;
    event.preventDefault();
    const full = !win.isFullScreen();
    win.setFullScreen(full);
    if (!full) win.maximize();
    store.set("windowed", full ? "" : "1");
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => {
    if (event.url.startsWith(`${ORIGIN}/`)) return;
    event.preventDefault();
    openExternal(event.url);
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit") win?.reload();
  });
  win.on("close", (event) => {
    if (leaving || !win) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "question",
      title: "Liitpos",
      message: "לסגור את הקופה?",
      detail: "אם יש תשלום באמצע, מסיימים אותו קודם.",
      buttons: ["סגירה", "חזרה לקופה"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (choice !== 0) event.preventDefault();
  });
  win.on("closed", () => {
    win = null;
  });
  void win.loadURL(`${ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    store = new Store(path.join(app.getPath("userData"), "register.json"));
    protocol.handle("capacitor", serve);
    session.defaultSession.setPermissionRequestHandler((contents, _permission, allow) => allow(contents.getURL().startsWith(`${ORIGIN}/`)));
    // Chromium writes sales to disk a little late. A register can lose power at any moment.
    setInterval(() => session.defaultSession.flushStorageData(), 3000).unref();
    openWindow();
    win?.on("query-session-end", () => {
      leaving = true;
      session.defaultSession.flushStorageData();
    });
  });
}
