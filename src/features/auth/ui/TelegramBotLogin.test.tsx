import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";
import { clearAccessToken, getAccessToken } from "@shared/api/tokens";

import { TelegramBotLogin } from "./TelegramBotLogin";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
let issued = 0;
let polls = 0;
let polled: string[] = [];
let checkAnswer: () => Response;

beforeEach(() => {
  issued = 0;
  polls = 0;
  polled = [];
  checkAnswer = () => Response.json({ session: polls < 2 ? null : { access_token: "signed-in", expires_in: 900 } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/telegram/actions/check")) {
        polls += 1;
        polled.push((JSON.parse(init?.body as string) as { token: string }).token);
        return checkAnswer();
      }
      if (!url.endsWith("/auth/telegram/deeplink")) return Response.json({ items: [], total: 0 });
      issued += 1;
      const bot_url = `https://t.me/shop_bot?start=webauth_${issued}`;
      return Response.json({ bot_url, token: `start${issued}`, expires_in: 300 });
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clearAccessToken();
  vi.unstubAllGlobals();
});

const button = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const href = () => container.querySelector("a")?.getAttribute("href");

async function start() {
  await act(async () => {
    root.render(
      // no retries: a refusal shows at once
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TelegramBotLogin />
      </QueryClientProvider>,
    );
  });
  await act(async () => button("Sign in with the Telegram bot").click());
}

it("signs this tab in once the bot confirms", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await start();
    await vi.waitFor(() => expect(href()).toBe("https://t.me/shop_bot?start=webauth_1"));
    expect(container.textContent).toContain("confirm the sign-in");
    await vi.waitFor(() => expect(polls).toBe(1));
    expect(getAccessToken()).toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(2500));
    await vi.waitFor(() => expect(getAccessToken()).toBe("signed-in"));
    expect(polls).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

it("shows the refusal when the sign-in was canceled in the bot", async () => {
  checkAnswer = () =>
    Response.json({ detail: "declined", code: "DEEPLINK_SIGNIN_DECLINED" }, { status: 401 });
  await start();
  await vi.waitFor(() => expect(container.textContent).toContain("The sign-in was canceled in Telegram"));
  expect(getAccessToken()).toBeNull();
});

it("polls with the new link's token after a renewal", async () => {
  checkAnswer = () => Response.json({ session: null });
  await start();
  await vi.waitFor(() => expect(polled).toEqual(["start1"]));

  await act(async () => button("Get a new link").click());
  await vi.waitFor(() => expect(href()).toBe("https://t.me/shop_bot?start=webauth_2"));
  await vi.waitFor(() => expect(polled.at(-1)).toBe("start2"));
  expect(issued).toBe(2);
});
