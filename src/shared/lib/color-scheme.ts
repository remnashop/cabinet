import { useSyncExternalStore } from "react";

import { readStorage, writeStorage } from "@shared/lib/safe-storage";
import { getTelegramColorScheme, subscribeTelegramColorScheme, setTelegramColors } from "@shared/telegram";

export type ColorScheme = "light" | "dark";
export type ColorSchemeMode = ColorScheme | "system";

const STORAGE_KEY = "cabinet_color_scheme";
const CANVAS = { dark: "#111111", light: "#f7f8fb" } as const;

export function parseColorScheme(value: string | null): ColorSchemeMode {
  // Preserve the cabinet's existing default on first visit.
  return value === "light" || value === "system" ? value : "dark";
}

export function resolveColorScheme(mode: ColorSchemeMode, system: ColorScheme): ColorScheme {
  return mode === "system" ? system : mode;
}

function systemScheme(): ColorScheme {
  return getTelegramColorScheme() ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

let state: { mode: ColorSchemeMode; scheme: ColorScheme } = { mode: "dark", scheme: "dark" };
const listeners = new Set<() => void>();

function apply(mode: ColorSchemeMode) {
  const scheme = resolveColorScheme(mode, systemScheme());
  document.documentElement.dataset.colorScheme = scheme;
  setTelegramColors(CANVAS[scheme]);
  if (state.mode === mode && state.scheme === scheme) return;
  state = { mode, scheme };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useColorScheme() {
  return useSyncExternalStore(subscribe, () => state);
}

export function setColorScheme(mode: ColorSchemeMode) {
  writeStorage(STORAGE_KEY, mode);
  apply(mode);
}

/** Run once, after Telegram's SDK is mounted and before React renders. */
export function initializeColorScheme() {
  apply(parseColorScheme(readStorage(STORAGE_KEY)));
  const refresh = () => { if (state.mode === "system") apply(state.mode); };
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  if (media.addEventListener) media.addEventListener("change", refresh);
  else media.addListener(refresh);
  subscribeTelegramColorScheme(refresh);
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) apply(parseColorScheme(readStorage(STORAGE_KEY)));
  });
}
