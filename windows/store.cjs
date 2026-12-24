const fs = require("node:fs");
const path = require("node:path");

/** Small key/value file, the Windows counterpart of Android SharedPreferences. */
class Store {
  constructor(file) {
    this.file = file;
    this.data = {};
    for (const candidate of [file, `${file}.bak`]) {
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, "utf8"));
        if (parsed && typeof parsed === "object") {
          this.data = parsed;
          break;
        }
      } catch {
        /* missing or cut off by a power loss: try the previous copy */
      }
    }
  }

  get(key) {
    const value = this.data[key];
    return typeof value === "string" ? value : "";
  }

  set(key, value) {
    const next = String(value ?? "");
    if (this.data[key] === next) return;
    this.data[key] = next;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    const handle = fs.openSync(temp, "w");
    try {
      fs.writeSync(handle, JSON.stringify(this.data));
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.bak`);
    fs.renameSync(temp, this.file);
  }
}

module.exports = { Store };
