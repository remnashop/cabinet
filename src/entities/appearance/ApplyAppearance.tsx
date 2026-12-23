import { useEffect } from "react";

import { useAppearanceQuery, useBrandName } from "@entities/appearance/api";
import { deriveTheme } from "@shared/lib/color";

const THEME_CSS_PROPERTIES = [
  "--color-primary",
  "--color-primary-foreground",
  "--color-primary-hover",
  "--color-accent",
  "--color-accent-foreground",
] as const;

// inline styles beat styles.css's @theme defaults, so a revert has to remove them
function applyTheme(primaryColor: string | null) {
  const root = document.documentElement.style;
  if (!primaryColor) {
    for (const property of THEME_CSS_PROPERTIES) root.removeProperty(property);
    return;
  }
  const theme = deriveTheme(primaryColor);
  root.setProperty("--color-primary", theme.primary);
  root.setProperty("--color-primary-foreground", theme.primaryForeground);
  root.setProperty("--color-primary-hover", theme.primaryHover);
  root.setProperty("--color-accent", theme.accent);
  root.setProperty("--color-accent-foreground", theme.accentForeground);
}

const CUSTOM_CSS_ELEMENT_ID = "custom-css";
const NO_THEME_COLORS: Record<string, string> = {};


// last in <head>, so it wins over the app's own styles at equal specificity
function applyCustomCss(css: string) {
  let element = document.getElementById(CUSTOM_CSS_ELEMENT_ID);
  if (!css) {
    element?.remove();
    return;
  }
  if (!element) {
    element = document.createElement("style");
    element.id = CUSTOM_CSS_ELEMENT_ID;
  }
  element.textContent = css;
  document.head.append(element);
}

/** Accent colors, theme, custom CSS, tab title and favicon from the admin's appearance settings. */
export function ApplyAppearance() {
  const { data } = useAppearanceQuery();
  const brandName = useBrandName();
  const primaryColor = data?.primaryColor ?? null;
  const faviconUrl = data?.faviconUrl ?? null;
  // absent from an appearance stored by an older cabinet
  const themeColors = data?.themeColors ?? NO_THEME_COLORS;
  const customCss = data?.customCss ?? "";

  useEffect(() => {
    applyTheme(primaryColor);
  }, [primaryColor]);

  // removed on change, so a color reset in the dashboard falls back to styles.css
  useEffect(() => {
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries(themeColors)) root.setProperty(`--color-${name}`, value);
    return () => {
      for (const name of Object.keys(themeColors)) root.removeProperty(`--color-${name}`);
    };
  }, [themeColors]);

  useEffect(() => {
    applyCustomCss(customCss);
  }, [customCss]);

  useEffect(() => {
    document.title = brandName;
  }, [brandName]);

  useEffect(() => {
    if (!faviconUrl) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.append(link);
    }
    link.removeAttribute("type");
    link.href = faviconUrl;
  }, [faviconUrl]);

  return null;
}
