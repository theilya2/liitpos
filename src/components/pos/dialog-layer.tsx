import { createContext, useContext, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Language, direction and theme class a dialog takes from the screen that opened it.
 * Dialogs live under <body>, so they no longer inherit these from the page.
 */
export const DialogTheme = createContext<{ lang?: string; dir?: "rtl" | "ltr"; className?: string }>({});

const CLOSE_MS = 180;

/**
 * The page is unmounted at once on close, so a copy of the layer plays the way out.
 * The copy is inert: it takes no touch, no focus, and removes itself.
 */
function playClose(node: HTMLElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const copy = node.cloneNode(true) as HTMLElement;
  copy.classList.add("is-closing");
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  for (const item of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
    item.removeAttribute("id");
    item.removeAttribute("role");
    item.removeAttribute("aria-modal");
  }
  document.body.appendChild(copy);
  const from = node.querySelectorAll<HTMLElement>("*");
  copy.querySelectorAll<HTMLElement>("*").forEach((item, index) => {
    if (from[index]?.scrollTop) item.scrollTop = from[index].scrollTop;
  });
  if (node.firstElementChild?.scrollTop && copy.firstElementChild) copy.firstElementChild.scrollTop = node.firstElementChild.scrollTop;
  window.setTimeout(() => copy.remove(), CLOSE_MS);
}

/**
 * Dimmed layer behind every sheet and dialog. It is attached to <body>, because a
 * page that animates or is a CSS container becomes the frame for fixed elements
 * inside it, and the window was then cut at the edges of that page.
 */
export function DialogLayer({ className = "z-40", children, ...rest }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const theme = useContext(DialogTheme);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (node?.isConnected) playClose(node);
    };
  }, []);

  return createPortal(
    <div {...rest} ref={ref} lang={theme.lang} dir={theme.dir} className={`dialog-layer fixed inset-0 flex items-end justify-center bg-ink/40 text-ink sm:items-center ${className} ${theme.className ?? ""}`}>
      {children}
    </div>,
    document.body,
  );
}
