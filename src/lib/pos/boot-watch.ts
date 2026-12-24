export const BOOT_HELP_ID = "boot-help";
export const BOOT_UPDATE_ID = "boot-update";

const STORE = "https://play.google.com/store/apps/details?id=";
export const WEBVIEW_STORE_URL = `${STORE}com.google.android.webview`;
/** On Android 7 to 9 the display component is Chrome itself. */
export const CHROME_STORE_URL = `${STORE}com.android.chrome`;

export type WebViewInfo = { version: number; old: boolean; updateUrl: string };

/** Null outside Android, where the component does not exist or updates with the program. */
export function webViewInfo(userAgent: string): WebViewInfo | null {
  const android = /Android (\d+)/.exec(userAgent);
  const chrome = /Chrome\/(\d+)/.exec(userAgent);
  if (!android || !chrome) return null;
  const version = Number(chrome[1]);
  return { version, old: version < MIN_WEBVIEW, updateUrl: Number(android[1]) < 10 ? CHROME_STORE_URL : WEBVIEW_STORE_URL };
}

/** Oldest Chrome / Android WebView the built bundle runs on (Vite's default target). */
export const MIN_WEBVIEW = 111;

/**
 * Runs from the static HTML, before the bundle. If the bundle never starts, the
 * loading screen would stay forever, so this says why. It must stay ES5: the
 * browsers it speaks to are the ones too old for the rest of the app.
 */
export const BOOT_WATCH = `(function () {
  var failure = "";
  window.addEventListener("error", function (event) {
    if (!failure && event.message) failure = String(event.message).slice(0, 160);
  });
  var match = /Chrom(?:e|ium)\\/(\\d+)/.exec(navigator.userAgent);
  var version = match ? Number(match[1]) : 0;
  var old = version > 0 && version < ${MIN_WEBVIEW};
  setTimeout(function () {
    var help = document.getElementById("${BOOT_HELP_ID}");
    if (!help) return;
    help.textContent = old
      ? "רכיב התצוגה במכשיר ישן מדי (גרסה " + version + ", צריך ${MIN_WEBVIEW} ומעלה). מעדכנים אותו, ואז סוגרים את הקופה ופותחים שוב. הנתונים נשארים."
      : "הטעינה נמשכת יותר מהרגיל. סוגרים את הקופה ופותחים שוב. לא מסירים אותה, כדי לא למחוק מכירות." + (failure ? " " + failure : "");
    var link = document.getElementById("${BOOT_UPDATE_ID}");
    var android = /Android (\\d+)/.exec(navigator.userAgent);
    if (!old || !link || !android) return;
    link.href = Number(android[1]) < 10 ? "${CHROME_STORE_URL}" : "${WEBVIEW_STORE_URL}";
    link.style.display = "flex";
  }, old ? 5000 : 20000);
})();`;
