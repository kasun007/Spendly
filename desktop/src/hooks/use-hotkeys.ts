import { useEffect, useRef } from "react";
import { isMac } from "./use-platform";

/**
 * Minimal global hotkey registry (design-spec §6).
 *
 * Key syntax:
 *   "n", "/", "?", "escape", "enter", "delete"   single keys
 *   "mod+k", "mod+shift+l", "mod+enter"           mod = ⌘ on macOS, Ctrl elsewhere
 *   "g d"                                         sequence: press G, then D within 1 s
 *
 * Single-key shortcuts are ignored while typing in a field unless `allowInInputs` is set.
 * Modifier shortcuts work everywhere. When several bindings match, the most recently
 * registered one wins, so a page can override an app-wide key.
 */

export interface HotkeyOptions {
  /** Higher wins when several bindings match (e.g. a page's "n" over the global "new expense"). Default 0. */
  priority?: number;
  enabled?: boolean;
  allowInInputs?: boolean;
  preventDefault?: boolean;
}

interface Binding {
  id: number;
  combo: Combo[];
  handler: (e: KeyboardEvent) => void;
  opts: HotkeyOptions;
}

interface Combo {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

const bindings: Binding[] = [];
let nextId = 1;
let pendingPrefix: { key: string; at: number } | null = null;
let listening = false;

const ALIASES: Record<string, string> = { esc: "escape", del: "delete", return: "enter", space: " " };

/** "mod+b" → ["mod", "b"]; a literal plus key: "+" → ["+"], "shift++" → ["shift", "+"]. */
function splitCombo(part: string): string[] {
  if (part === "+") return ["+"];
  if (part.endsWith("++")) return [...part.slice(0, -2).split("+"), "+"];
  return part.split("+");
}

function parse(keys: string): Combo[] {
  return keys
    .trim()
    .split(/\s+/)
    .map((part) => {
      const tokens = splitCombo(part.toLowerCase());
      const key = tokens.pop()!;
      return {
        key: ALIASES[key] ?? key,
        mod: tokens.includes("mod"),
        shift: tokens.includes("shift"),
        alt: tokens.includes("alt"),
      };
    });
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable || el.getAttribute("role") === "combobox";
}

function matches(c: Combo, e: KeyboardEvent): boolean {
  const key = e.key.toLowerCase();
  const target = c.key === "delete" ? key === "delete" || key === "backspace" : key === c.key;
  if (!target) return false;
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  if (c.mod !== mod) return false;
  if (c.alt !== e.altKey) return false;
  // Symbols like "?" or "/" already encode shift state in e.key.
  const isLetter = /^[a-z]$/.test(c.key);
  if ((isLetter || c.mod || c.key === "enter" || c.key === "tab") && c.shift !== e.shiftKey) return false;
  return true;
}

/**
 * Modifier shortcuts (mod+…) run in the capture phase so focused widgets such as
 * select triggers can't swallow them; plain keys run in the bubble phase so
 * dialogs and inputs handle their own keys first.
 */
function onKeyDownCapture(e: KeyboardEvent) {
  if (e.isComposing) return;
  dispatch(e, true);
}

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing) return;
  dispatch(e, false);
}

function dispatch(e: KeyboardEvent, capture: boolean) {
  const typing = isTypingTarget(e.target);
  const now = Date.now();
  const prefix = pendingPrefix && now - pendingPrefix.at < 1000 ? pendingPrefix : null;
  pendingPrefix = null;

  // Highest priority first, then the most recently registered.
  const ordered = [...bindings].sort((a, b) => (b.opts.priority ?? 0) - (a.opts.priority ?? 0) || b.id - a.id);
  for (const b of ordered) {
    if (b.opts.enabled === false) continue;
    const last = b.combo[b.combo.length - 1];
    const usesMod = b.combo.some((c) => c.mod);
    if (usesMod !== capture) continue;
    if (typing && !usesMod && !b.opts.allowInInputs) continue;

    if (b.combo.length === 2) {
      if (!prefix || prefix.key !== b.combo[0].key || !matches(last, e)) continue;
    } else if (!matches(last, e)) {
      continue;
    }
    if (b.opts.preventDefault !== false) {
      e.preventDefault();
      if (capture) e.stopPropagation();
    }
    b.handler(e);
    return;
  }

  // Remember a possible sequence prefix (e.g. "g").
  if (!capture && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const key = e.key.toLowerCase();
    if (bindings.some((b) => b.combo.length === 2 && b.combo[0].key === key && b.opts.enabled !== false)) {
      pendingPrefix = { key, at: now };
    }
  }
}

function ensureListener() {
  if (listening || typeof window === "undefined") return;
  window.addEventListener("keydown", onKeyDownCapture, true);
  window.addEventListener("keydown", onKeyDown);
  listening = true;
}

export function useHotkey(keys: string, handler: (e: KeyboardEvent) => void, opts: HotkeyOptions = {}) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const { enabled, allowInInputs, preventDefault, priority } = opts;

  useEffect(() => {
    ensureListener();
    const binding: Binding = {
      id: nextId++,
      combo: parse(keys),
      handler: (e) => handlerRef.current(e),
      opts: { enabled, allowInInputs, preventDefault, priority },
    };
    bindings.push(binding);
    return () => {
      const idx = bindings.findIndex((b) => b.id === binding.id);
      if (idx >= 0) bindings.splice(idx, 1);
    };
  }, [keys, enabled, allowInInputs, preventDefault, priority]);
}

/** Human label for a key string: "mod+shift+l" → ["⌘", "⇧", "L"] or ["Ctrl", "Shift", "L"]. */
export function keyLabel(keys: string): string[] {
  const mac = isMac();
  return keys
    .split(/\s+/)
    .flatMap((part) => splitCombo(part))
    .map((k) => {
      switch (k.toLowerCase()) {
        case "mod":
          return mac ? "⌘" : "Ctrl";
        case "shift":
          return mac ? "⇧" : "Shift";
        case "alt":
          return mac ? "⌥" : "Alt";
        case "enter":
          return mac ? "↵" : "Enter";
        case "escape":
          return "Esc";
        case "delete":
          return "Del";
        default:
          return k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1);
      }
    });
}
