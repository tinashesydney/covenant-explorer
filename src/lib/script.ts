import type { ChainRole } from "../types";

export function scriptAttributes(role: ChainRole): { lang: "he" | "arc" | "grc"; dir: "rtl" | "ltr" } {
  if (role === "hebrew") return { lang: "he", dir: "rtl" };
  if (role === "aramaic") return { lang: "arc", dir: "rtl" };
  return { lang: "grc", dir: "ltr" };
}

/** Move a roving tabindex. Arrow keys wrap. Home and End jump to the ends. */
export function nextRovingIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
