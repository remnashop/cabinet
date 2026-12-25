import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectApp, ConnectButton, ConnectStep, PlatformId } from "@entities/connect-guide/api";
import type { OwnSubscription } from "@entities/subscription/api";
import i18n from "@shared/i18n";
import { until as retry } from "@shared/testing/until";
import { NavHiddenContext } from "@widgets/app-shell/nav-items";

import { GuideView } from "./GuideView";

const telegram = vi.hoisted(() => ({ miniApp: false, openExternal: vi.fn() }));
vi.mock("@shared/telegram", async (original) => ({
  ...(await original<object>()),
  isMiniApp: () => telegram.miniApp,
  openExternal: telegram.openExternal,
  haptic: () => undefined,
  useTelegramBackButton: () => undefined,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINUX = "Mozilla/5.0 (X11; Linux x86_64)";
const step = (title: string, ...buttons: ConnectButton[]): ConnectStep => ({
  title: { ru: title },
  body: { ru: `Текст: ${title}` },
  icon: "info",
  buttons,
});
const store: ConnectButton = { kind: "external", label: { ru: "Скачать" }, url: "https://store.example/a" };
const open: ConnectButton = { kind: "deep_link", label: { ru: "Добавить" }, template: "app://add/{{SUBSCRIPTION_LINK}}", encode: "raw" };
const LONG: ConnectApp = {
  id: "long",
  name: "Long",
  featured: true,
  steps: [step("Установите", store), step("Разрешите запуск"), step("Добавьте", open), step("Включите TUN"), step("Подключитесь")],
};
const SHORT: ConnectApp = { id: "short", name: "Short", featured: false, steps: [step("Поставьте Short", store), step("Добавьте в Short", open)] };
const SUB = { id: 1, url: "https://sub.example/abc", connect_signature: "A".repeat(43), external_squad: null } as unknown as OwnSubscription;
const START = "Начать настройку на этом устройстве";

let container: HTMLElement;
let root: ReturnType<typeof createRoot>;
const setNavHidden = vi.fn();
const writeText = vi.fn(async () => undefined);

const until = (check: () => boolean) =>
  retry(() => {
    if (!check()) throw new Error(`not yet: ${container.textContent}`);
  });
const labelled = (text: string) =>
  [...container.querySelectorAll<HTMLElement>("button, a")].filter((el) => [el, ...el.querySelectorAll("*")].some((part) => part.textContent === text));
const code = () => container.querySelector(".bg-white svg");
const heading = () => container.querySelector("h2")?.textContent;
const at = (title: string) => until(() => heading() === title);
const press = async (text: string) => {
  await until(() => labelled(text).length > 0);
  await act(async () => labelled(text)[0].click());
};
// the header's arrow is an icon alone
const back = () => act(async () => container.querySelector<HTMLElement>("header button")!.click());

async function show(apps: ConnectApp[], platforms: PlatformId[] = ["linux"]) {
  await act(async () =>
    root.render(
      <NavHiddenContext.Provider value={setNavHidden}>
        <MemoryRouter initialEntries={["/connect"]}>
          <Routes>
            <Route path="/" element={<h2>Главная</h2>} />
            <Route path="/connect" element={<GuideView guide={{ platforms: platforms.map((id) => ({ id, apps })) }} subscription={SUB} />} />
          </Routes>
        </MemoryRouter>
      </NavHiddenContext.Provider>,
    ),
  );
}

beforeEach(async () => {
  await i18n.changeLanguage("ru");
  localStorage.clear();
  telegram.miniApp = false;
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // a promise, as new Chrome answers
  vi.stubGlobal("scrollTo", vi.fn().mockResolvedValue(undefined));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(LINUX);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GuideView", () => {
  it("walks every step of the guide", async () => {
    await show([LONG]);
    await press(START);
    for (const [i, title] of ["Установите", "Разрешите запуск", "Добавьте", "Включите TUN"].entries()) {
      await at(title);
      expect(container.textContent).toContain(`Шаг ${i + 1} из 5`);
      expect(container.textContent).toContain(`Текст: ${title}`);
      await press("Дальше");
    }
    await at("Подключитесь");
    expect(labelled("Дальше")).toHaveLength(0);
    await press("Готово");
    await at("Главная");
  });

  it("starts over when the app changes", async () => {
    await show([LONG, SHORT]);
    await press(START);
    await at("Установите");
    await press("Включите TUN");
    await at("Включите TUN");
    await press("Сменить");
    await at("Выберите приложение");
    await press("Short");
    await at("Поставьте Short");
    expect(container.textContent).toContain("Шаг 1 из 3");
    expect(localStorage.getItem("cabinet_connect_app_linux")).toBe("short");
  });

  // the phone's line under the progress and the computer's row
  it("names the app and changes it from any step", async () => {
    await show([LONG, SHORT]);
    await press(START);
    await at("Установите");
    expect(labelled("Сменить")).toHaveLength(2);
    await press("Дальше");
    await at("Разрешите запуск");
    expect(labelled("Сменить")).toHaveLength(2);
  });

  it("keeps what is under the step in place from step to step", async () => {
    await show([LONG]);
    await press(START);
    await at("Установите");
    const whole = labelled("Вся инструкция")[0];
    await press("Дальше");
    await at("Разрешите запуск");
    expect(labelled("Вся инструкция")[0]).toBe(whole);
  });

  it("offers no app choice for a single app", async () => {
    await show([LONG]);
    await press(START);
    await at("Установите");
    expect(labelled("Сменить")).toHaveLength(0);
  });

  it("lists apps plainly when none is recommended", async () => {
    localStorage.setItem("cabinet_connect_app_linux", "gone");
    await show([{ ...LONG, featured: false }, SHORT]);
    await press(START);
    await at("Установите");
    await press("Сменить");
    await at("Выберите приложение");
    expect(container.textContent).not.toMatch(/[Рр]екоменд|Другие приложения/);
  });

  it("opens every one of six downloads", async () => {
    const files = [1, 2, 3, 4, 5, 6].map((n): ConnectButton => ({ kind: "external", label: { ru: `Файл ${n}` }, url: `https://store.example/${n}` }));
    await show([{ ...LONG, steps: [step("Установите", ...files), step("Добавьте", open)] }]);
    await press(START);
    for (const n of [1, 2, 3, 4, 5, 6]) await press(`Файл ${n}`);
    expect(telegram.openExternal.mock.calls.flat()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `https://store.example/${n}`));
  });

  it.each(["androidtv", "appletv"] as const)("shows a lone %s and keeps its pairing instructions", async (platform) => {
    const pair = step("Сопряжение", { kind: "copy_link", label: {} });
    pair.body = { ru: "Введите код с экрана телевизора" };
    await show([{ ...LONG, steps: [pair] }], [platform]);
    await press(i18n.t(`connect.platforms.${platform}`));
    await at("Сопряжение");
    expect(container.textContent).toContain(pair.body.ru);
    expect(container.textContent).not.toContain("Отсканируйте код в Long");
    expect(container.querySelector(".lucide-tv")).not.toBeNull();
    expect(code()).toBeNull();
    await press("Скопировать ссылку");
    expect(writeText).toHaveBeenCalledWith(SUB.url);
  });

  it("keeps the scan hint when the guide has no adding step", async () => {
    await show([{ ...LONG, steps: [step("Установка", store)] }]);
    await press("Настроить на другом устройстве");
    await press("Linux");
    await at("Установка");
    await press("Дальше");
    await at("Подписка");
    expect(container.textContent).toContain("Отсканируйте код в Long");
    await until(() => code() !== null);
    await press("Вся инструкция");
    await until(() => heading() === "Long");
    expect(container.textContent).not.toContain("Отсканируйте код");
  });

  it("asks a TV to scan nothing: it has no camera", async () => {
    await show([{ ...LONG, steps: [step("Добавьте", open)] }], ["androidtv"]);
    await press("Android TV");
    await at("Добавьте");
    expect(container.textContent).toContain("Скопируйте ссылку и вставьте её в Long на телевизоре");
    expect(container.textContent).not.toContain("Отсканируйте код в Long");
    expect(container.querySelector(".lucide-tv")).not.toBeNull();
    expect(code()).toBeNull();
  });

  it("gives another device the code and the links to carry over", async () => {
    await show([LONG], ["linux", "android"]);
    await press("Настроить на другом устройстве");
    await press("Другие платформы");
    await press("Linux");
    await at("Установите");
    await press("Скачать");
    expect(telegram.openExternal).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith("https://store.example/a");
    await press("Дальше");
    await at("Разрешите запуск");
    await press("Дальше");
    await at("Добавьте");
    expect(container.textContent).toContain("Отсканируйте код в Long");
    expect(container.textContent).not.toContain("Текст: Добавьте");
    expect(container.querySelector('a[href^="app:"]')).toBeNull();
    await press("Скопировать ссылку");
    expect(writeText).toHaveBeenLastCalledWith(SUB.url);
  });

  it("returns from the whole guide to the same step, then back to the start", async () => {
    await show([LONG]);
    await press(START);
    await at("Установите");
    await press("Дальше");
    await at("Разрешите запуск");
    await press("Вся инструкция");
    await until(() => container.textContent!.includes("Текст: Подключитесь"));
    await back();
    await at("Разрешите запуск");
    await back();
    await at("Установите");
    await back();
    await until(() => labelled(START).length > 0);
  });

  it("stays on the last step when a refetched guide gets shorter", async () => {
    await show([LONG]);
    await press(START);
    await at("Установите");
    await press("Подключитесь");
    await at("Подключитесь");
    await show([{ ...LONG, steps: LONG.steps.slice(0, 4) }]);
    await at("Включите TUN");
    expect(container.textContent).toContain("Шаг 4 из 4");
    await back();
    await at("Добавьте");
  });

  it("ends with turning the VPN on when the guide stops at the adding", async () => {
    await show([{ ...LONG, steps: [step("Добавьте", open)] }]);
    await press(START);
    await at("Добавьте");
    expect(labelled("Готово")).toHaveLength(0);
    await press("Дальше");
    await at("Включите VPN");
    expect(container.textContent).toContain("в приложении Long");
    await press("Готово");
    await at("Главная");
  });

  it("copies a store link of the adding step for another device", async () => {
    await show([{ ...LONG, steps: [step("Установите и добавьте", store, open)] }]);
    await press("Настроить на другом устройстве");
    await press("Linux");
    await at("Установите и добавьте");
    expect(container.textContent).toMatch(/установите Long[^]*Отсканируйте код в Long/);
    await press("Скачать");
    expect(telegram.openExternal).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith("https://store.example/a");
  });

  it("goes on to another device from the last step", async () => {
    await show([LONG]);
    await press(START);
    await at("Установите");
    expect(labelled("Настроить на другом устройстве")).toHaveLength(0);
    await press("Подключитесь");
    await at("Подключитесь");
    // the main button stays where "next" was
    const order = [...container.querySelectorAll("button")].map((b) => b.textContent);
    expect(order.indexOf("Готово")).toBeGreaterThan(order.indexOf("Настроить на другом устройстве"));
    await press("Настроить на другом устройстве");
    await until(() => container.textContent!.includes("Выберите платформу для подключения"));
  });

  it("hides the nav on steps only", async () => {
    await show([LONG]);
    expect(setNavHidden).toHaveBeenLastCalledWith(false);
    await press(START);
    await at("Установите");
    expect(setNavHidden).toHaveBeenLastCalledWith(true);
    await back();
    await until(() => labelled(START).length > 0);
    expect(setNavHidden).toHaveBeenLastCalledWith(false);
  });

  it("goes through the browser from a Mini App", async () => {
    telegram.miniApp = true;
    await show([SHORT]);
    await press(START);
    await press("Дальше");
    await at("Добавьте в Short");
    expect(container.textContent).toContain("Сначала откроется браузер");
    await press("Добавить");
    expect(telegram.openExternal).toHaveBeenCalledWith(expect.stringMatching(/\/connect\/open#[\w-]+$/));
  });
});
