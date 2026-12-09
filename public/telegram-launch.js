// iOS Telegram can reload the Mini App and drop the launch hash before the app's modules run;
// this runs from <head>, while the hash with the fresh initData is still there
window.__tgLaunchHash = location.hash;

// Restore the explicit preference before the app paints. The SDK resolves
// Telegram's live theme (including changes) as soon as it is mounted.
try {
  const mode = localStorage.getItem("cabinet_color_scheme");
  let light = mode === "light";
  if (mode === "system") {
    const raw = new URLSearchParams(location.hash.slice(1)).get("tgWebAppThemeParams");
    const bg = raw ? JSON.parse(raw).bg_color : null;
    light = window.matchMedia("(prefers-color-scheme: light)").matches;
    if (typeof bg === "string" && /^#[0-9a-f]{6}$/i.test(bg)) {
      const r = parseInt(bg.slice(1, 3), 16);
      const g = parseInt(bg.slice(3, 5), 16);
      const b = parseInt(bg.slice(5, 7), 16);
      light = (r * 299 + g * 587 + b * 114) / 1000 >= 128;
    }
  }
  document.documentElement.dataset.colorScheme = light ? "light" : "dark";
} catch {
  // Disabled storage or malformed launch data must never stop the application.
}
