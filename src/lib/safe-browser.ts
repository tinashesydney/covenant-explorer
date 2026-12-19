export const THEME_STORAGE_KEY = "covenant-explorer-theme";
export const LOCATION_REPLACE_DELAY_MS = 300;

/** Read storage without throwing when the browser blocks it. */
export function readLocalStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Write storage without throwing when the browser blocks it. */
export function writeLocalStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode and locked-down browsers can reject storage.
  }
}

/** Replace the address bar, ignoring Safari's replaceState rate limit. */
export function replaceLocationHref(href: string): void {
  try {
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current !== href) window.history.replaceState(null, "", href);
  } catch {
    // Safari throws SecurityError after about 100 replaceState calls in 30 seconds.
  }
}

/** Trailing debounce so rapid selection changes share one history write. */
export function createTrailingScheduler(delay: number, task: (value: string) => void): {
  schedule: (value: string) => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    schedule(value: string) {
      if (timer !== undefined) globalThis.clearTimeout(timer);
      timer = globalThis.setTimeout(() => {
        timer = undefined;
        task(value);
      }, delay);
    },
    cancel() {
      if (timer !== undefined) globalThis.clearTimeout(timer);
      timer = undefined;
    },
  };
}
