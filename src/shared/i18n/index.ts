import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { readStorage, writeStorage } from "@shared/lib/safe-storage";

import en from "./locales/en.json";
import ru from "./locales/ru.json";
import { fetchOverrides, mountedLanguages } from "./overrides";

const BUILT_IN = { en, ru };
const MOUNTED = mountedLanguages();
const languages = new Set([...Object.keys(BUILT_IN), ...MOUNTED]);
// a slow network: the page opens with the shipped texts, the shop's replace them once they arrive
const FIRST_RENDER_WAIT_MS = 3000;

/** Two-letter codes: the shipped ones, then those the shop added as files, but for a file that failed to load. */
export function supportedLanguages(): string[] {
  return [...languages];
}

const STORAGE_KEY = "cabinet_language";

export function isSupportedLanguage(value: string | null | undefined): value is string {
  return value != null && languages.has(value);
}

/** "Русский": by default in the language itself, so a reader of only that one still finds it. */
export function languageName(language: string, inLanguage = language): string {
  const name = new Intl.DisplayNames([inLanguage], { type: "language" }).of(language) ?? language;
  return name.charAt(0).toLocaleUpperCase(inLanguage) + name.slice(1);
}

function detectInitialLanguage(): string {
  const stored = readStorage(STORAGE_KEY);
  if (isSupportedLanguage(stored)) return stored;
  const code = navigator.language.split("-")[0];
  // browsers name the two written forms of Norwegian, the backend has one
  const browserLanguage = code === "nb" || code === "nn" ? "no" : code;
  return isSupportedLanguage(browserLanguage) ? browserLanguage : "en";
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ru: { translation: ru } },
  lng: detectInitialLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  react: { bindI18nStore: "added" },
});

async function loadTexts(language: string): Promise<void> {
  const texts = await fetchOverrides(language, en);
  if (texts) {
    i18n.addResourceBundle(language, "translation", texts, true, true);
  } else if (!(language in BUILT_IN)) {
    languages.delete(language);
    if (i18n.language !== language) return;
    await i18n.changeLanguage(detectInitialLanguage());
    // still the customer's choice on the next visit, when the file may load
    writeStorage(STORAGE_KEY, language);
  }
}

/** Lays the shop's own texts over the shipped ones; before the first render, or they would flash. */
export async function applyTextOverrides(): Promise<void> {
  const shown = MOUNTED.filter((language) => language === i18n.language || language === "en");
  if (shown.length > 0) {
    await Promise.race([
      Promise.all(shown.map(loadTexts)),
      new Promise((resolve) => setTimeout(resolve, FIRST_RENDER_WAIT_MS)),
    ]);
  }
  for (const language of MOUNTED) if (!shown.includes(language)) void loadTexts(language);
}

document.documentElement.lang = i18n.language;

i18n.on("languageChanged", (language) => {
  writeStorage(STORAGE_KEY, language);
  document.documentElement.lang = language;
});

export default i18n;
