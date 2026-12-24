import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 64rem)";

function subscribe(change: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** True when the top bar is shown instead of the bottom navigation. Same breakpoint as Tailwind `lg`. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => true);
}
