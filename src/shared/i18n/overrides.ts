// The shop's own texts: files in the container's locales/ folder, "<language>.json" with only the changed keys.
// nginx writes the languages it found into index.html, so a shop without them makes no extra request.
interface Texts {
  [key: string]: string | Texts;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mountedLanguages(): string[] {
  const content = document.querySelector<HTMLMetaElement>('meta[name="cabinet-locales"]')?.content ?? "";
  // vite dev leaves nginx's placeholder in place
  return content.split(",").filter((code) => /^[a-z]{2}$/.test(code));
}

/** Keeps what fits the shipped texts' shape: a string over a whole section would drop every text in it. */
function pickTexts(overrides: Record<string, unknown>, shipped: Texts): Texts {
  const picked: Texts = {};
  for (const [key, value] of Object.entries(overrides)) {
    const original = shipped[key];
    if (isObject(original)) {
      if (isObject(value)) picked[key] = pickTexts(value, original);
    } else if (typeof value === "string" && value !== "") {
      // empty: not translated yet
      // no original: a plural form English doesn't have
      picked[key] = value;
    }
  }
  return picked;
}

/** Null when the file can't be read or parsed: the shipped texts stay. */
export async function fetchOverrides(language: string, shipped: Texts): Promise<Texts | null> {
  try {
    const response = await fetch(`/locales/${language}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const overrides: unknown = await response.json();
    if (!isObject(overrides)) throw new Error("not a JSON object");
    return pickTexts(overrides, shipped);
  } catch (error) {
    console.error(`locales/${language}.json is ignored:`, error);
    return null;
  }
}
