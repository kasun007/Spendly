import { platform } from "@tauri-apps/plugin-os";

/**
 * Platform detection for shortcut labels (⌘ vs Ctrl).
 * Inside Tauri we ask the OS plugin; in a plain browser (npm run dev) we fall back to the user agent.
 */

let cached: boolean | null = null;

const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function isMac(): boolean {
  if (cached !== null) return cached;
  if (inTauri()) {
    try {
      cached = platform() === "macos";
      return cached;
    } catch {
      /* fall through */
    }
  }
  cached = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  return cached;
}

export const modKey = () => (isMac() ? "⌘" : "Ctrl");
