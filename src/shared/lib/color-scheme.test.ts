import { expect, it, vi } from "vitest";

import { parseColorScheme, resolveColorScheme, setColorScheme } from "./color-scheme";
import { deriveTheme } from "./color";
import { setTelegramColors } from "@shared/telegram";

vi.mock("@shared/telegram", () => ({
  getTelegramColorScheme: () => null,
  subscribeTelegramColorScheme: () => {},
  setTelegramColors: vi.fn(),
}));

it("preserves dark on first launch or invalid storage", () => {
  expect(parseColorScheme(null)).toBe("dark");
  expect(parseColorScheme("invalid")).toBe("dark");
  expect(parseColorScheme("system")).toBe("system");
});

it("explicit preferences override the system, while system follows it", () => {
  expect(resolveColorScheme("light", "dark")).toBe("light");
  expect(resolveColorScheme("dark", "light")).toBe("dark");
  expect(resolveColorScheme("system", "light")).toBe("light");
  expect(resolveColorScheme("system", "dark")).toBe("dark");
});

it("updates the document, persists selection and matches Telegram chrome", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  try {
    setColorScheme("light");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(localStorage.getItem("cabinet_color_scheme")).toBe("light");
    expect(setTelegramColors).toHaveBeenLastCalledWith("#f7f8fb");
    setColorScheme("system");
    expect(document.documentElement.dataset.colorScheme).toBe("dark");
    expect(setTelegramColors).toHaveBeenLastCalledWith("#111111");
  } finally {
    vi.unstubAllGlobals();
    localStorage.removeItem("cabinet_color_scheme");
    delete document.documentElement.dataset.colorScheme;
  }
});

it("keeps dark branding unchanged and adapts bright accents for light backgrounds", () => {
  expect(deriveTheme("#ff7043").primary).toBe("#ff7043");
  expect(deriveTheme("#ff7043", "light").primary).not.toBe("#ff7043");
  expect(deriveTheme("#123456", "light").primary).toBe("#123456");
});
