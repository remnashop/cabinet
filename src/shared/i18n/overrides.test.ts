import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Reply = string | Promise<Response>;

async function load(locales: string, files: Record<string, Reply>, browser = "en-US") {
  document.head.innerHTML = `<meta name="cabinet-locales" content="${locales}">`;
  vi.spyOn(navigator, "language", "get").mockReturnValue(browser);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const reply = files[url.replace(/^\/locales\/|\.json$/g, "")];
      if (reply === undefined) return new Response("", { status: 404 });
      return typeof reply === "string" ? new Response(reply) : reply;
    }),
  );
  const module = await import("@shared/i18n");
  return { ...module, i18n: module.default };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetModules();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.innerHTML = "";
});

it("lays the shop's texts over the shipped ones", async () => {
  const { i18n, applyTextOverrides } = await load("ru", { ru: '{"nav":{"purchase":"Тарифы"}}' }, "ru-RU");
  await applyTextOverrides();
  expect(i18n.t("nav.purchase")).toBe("Тарифы");
  expect(i18n.t("nav.profile")).toBe("Профиль");
});

it("adds a language, English where it has no text", async () => {
  const uk = '{"nav":{"purchase":"Купити","referral":""}}';
  const { i18n, applyTextOverrides, supportedLanguages } = await load("uk", { uk }, "uk-UA");
  await applyTextOverrides();
  expect(supportedLanguages()).toEqual(["en", "ru", "uk"]);
  expect(i18n.language).toBe("uk");
  expect(i18n.t("nav.purchase")).toBe("Купити");
  expect(i18n.t("nav.profile")).toBe("Profile");
  expect(i18n.t("nav.referral")).toBe(i18n.t("nav.referral", { lng: "en" }));
});

it("keeps the shipped texts when a file is broken", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { i18n, applyTextOverrides, supportedLanguages } = await load("ru", { ru: '{"nav":' }, "ru-RU");
  await applyTextOverrides();
  expect(i18n.t("nav.purchase")).toBe("Купить");
  expect(supportedLanguages()).toEqual(["en", "ru"]);
});

it("drops an added language that failed to load, but remembers the choice", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  localStorage.setItem("cabinet_language", "uk");
  const { i18n, applyTextOverrides, supportedLanguages } = await load("uk", {}, "ru-RU");
  await applyTextOverrides();
  expect(supportedLanguages()).toEqual(["en", "ru"]);
  expect(i18n.language).toBe("ru");
  expect(localStorage.getItem("cabinet_language")).toBe("uk");
});

it("ignores a value of the wrong shape", async () => {
  const ru = '{"nav":"x","common":{"save":5,"retry":{"a":"b"}},"pages":{"profile":"Я"}}';
  const { i18n, applyTextOverrides } = await load("ru", { ru }, "ru-RU");
  await applyTextOverrides();
  expect(i18n.t("nav.purchase")).toBe("Купить");
  expect(i18n.t("common.save")).toBe("Сохранить");
  expect(i18n.t("common.retry")).toBe("Повторить");
  expect(i18n.t("pages.profile")).toBe("Я");
});

it("waits for the shown language only", async () => {
  const never = new Promise<Response>(() => undefined);
  const { i18n, applyTextOverrides } = await load("de,ru", { de: never, ru: '{"nav":{"purchase":"Тарифы"}}' }, "ru-RU");
  await applyTextOverrides();
  expect(i18n.t("nav.purchase")).toBe("Тарифы");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("opens without a slow file and shows its texts once they arrive", async () => {
  vi.useFakeTimers();
  let arrive: (response: Response) => void = () => undefined;
  const slow = new Promise<Response>((resolve) => (arrive = resolve));
  const { i18n, applyTextOverrides } = await load("uk", { uk: slow }, "uk-UA");
  const applied = applyTextOverrides();
  await vi.advanceTimersByTimeAsync(3000);
  await applied;

  // the same module registry as the fresh i18n, or the hook would read another instance
  const { useTranslation } = await import("react-i18next");
  const container = document.createElement("div");
  const root = createRoot(container);
  const Label = () => useTranslation().t("nav.profile");
  act(() => root.render(createElement(Label)));
  expect(container.textContent).toBe("Profile");
  await act(async () => {
    arrive(new Response('{"nav":{"profile":"Профіль"}}'));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(container.textContent).toBe("Профіль");
  expect(i18n.language).toBe("uk");
  act(() => root.unmount());
});

it("requests nothing without files, nginx's placeholder included", async () => {
  const { applyTextOverrides, supportedLanguages } = await load("<!--# echo var='cabinet_locales' -->", {});
  await applyTextOverrides();
  expect(supportedLanguages()).toEqual(["en", "ru"]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ["nb-NO", "no"],
  ["nn", "no"],
  ["fil-PH", "en"],
  ["fi-FI", "fi"],
])("reads the browser's %s as %s", async (browser, language) => {
  const { i18n } = await load("fi,no", {}, browser);
  expect(i18n.language).toBe(language);
});

it("names a language in itself and in another one", async () => {
  const { languageName } = await load("", {});
  expect(languageName("ru")).toBe("Русский");
  expect(languageName("uk")).toBe("Українська");
  expect(languageName("en", "ru")).toBe("Английский");
});
