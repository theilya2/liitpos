import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { BOOT_HELP_ID, BOOT_WATCH, CHROME_STORE_URL, WEBVIEW_STORE_URL, webViewInfo } from "./boot-watch.ts";

function run(chrome: number, options: { started?: boolean; error?: string } = {}) {
  const help = { textContent: "" };
  const link = { href: "", style: { display: "none" } };
  let delay = 0;
  let later = () => {};
  let onError = (_: { message: string }) => {};
  runInNewContext(BOOT_WATCH, {
    window: { addEventListener: (_: string, handler: typeof onError) => (onError = handler) },
    navigator: { userAgent: `Mozilla/5.0 (Linux; Android 9; wv) Chrome/${chrome}.0.1.2 Mobile` },
    document: { getElementById: (id: string) => (options.started ? null : id === BOOT_HELP_ID ? help : link) },
    setTimeout: (handler: () => void, ms: number) => {
      later = handler;
      delay = ms;
    },
  });
  if (options.error) onError({ message: options.error });
  later();
  return { text: help.textContent, delay, link };
}

test("an old WebView is told which component to update", () => {
  const { text, delay, link } = run(83, { error: "Uncaught SyntaxError" });
  assert.match(text, /גרסה 83/);
  assert.equal(link.style.display, "flex");
  assert.equal(link.href, CHROME_STORE_URL);
  assert.equal(delay, 5000);
});

test("a current WebView that stalls shows the error", () => {
  const { text, link } = run(145, { error: "boom" });
  assert.match(text, /boom/);
  assert.equal(link.style.display, "none");
});

test("nothing is written once the register has started", () => {
  assert.equal(run(83, { started: true }).text, "");
});

test("the update link fits the Android version, and other systems get none", () => {
  assert.deepEqual(webViewInfo("Linux; Android 9; wv Chrome/83.0"), { version: 83, old: true, updateUrl: CHROME_STORE_URL });
  assert.deepEqual(webViewInfo("Linux; Android 11; wv Chrome/145.0"), { version: 145, old: false, updateUrl: WEBVIEW_STORE_URL });
  assert.equal(webViewInfo("Windows NT 10.0 Chrome/145.0"), null);
});
