#!/usr/bin/env node
/**
 * Build the Windows register: the same offline shell as Android, copied into
 * `windows/www`, then the installer in `dist/windows`. Runs on Windows.
 * `--trial` builds the demo register. `--shell` stops before the installer.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const windows = join(root, "windows");
const client = join(root, "dist", "client");
const trial = process.argv.includes("--trial");
const www = join(windows, "www");

function run(command, cwd = root) {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    stdio: "inherit",
    env: { VITE_PUBLIC_ORIGIN: "https://liitpos.185-250-36-27.sslip.io", ...process.env, VITE_DEMO_MODE: trial ? "1" : "", LIITPOS_TRIAL: trial ? "1" : "" },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("node scripts/with-app-env.mjs node node_modules/vite/bin/vite.js build --config vite.android.config.ts");
if (!existsSync(join(client, "index.html"))) {
  console.error("build-windows: dist/client/index.html is missing.");
  process.exit(1);
}
rmSync(www, { recursive: true, force: true });
cpSync(client, www, { recursive: true });
if (process.argv.includes("--shell")) process.exit(0);
if (!existsSync(join(windows, "node_modules"))) run("npm ci", windows);
run("npm run dist", windows);
