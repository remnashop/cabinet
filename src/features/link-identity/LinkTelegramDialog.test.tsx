import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";

import { LinkTelegramDialog } from "./LinkTelegramDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
let checkAnswers: (Response | "offline")[];
let seenState: unknown = null;

beforeEach(() => {
  seenState = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/telegram/deeplink")) {
        return Response.json({ bot_url: "https://t.me/shop_bot?start=webauth_t1", token: "t1", expires_in: 300 });
      }
      if (url.endsWith("/telegram/actions/check")) {
        const next = checkAnswers.shift()!;
        if (next === "offline") throw new TypeError("Failed to fetch");
        return next;
      }
      return Response.json({ items: [], total: 0 });
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Probe() {
  const state: unknown = useLocation().state;
  useEffect(() => {
    seenState = state;
  }, [state]);
  return null;
}

async function open(onClose: () => void) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/profile"]}>
          <Probe />
          <LinkTelegramDialog open onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

it("finishes the link in this tab once the bot is confirmed", async () => {
  checkAnswers = [Response.json({ result: null }), Response.json({ result: { status: "linked" } })];
  const onClose = vi.fn();
  await open(onClose);

  // the navigation's state reaches the route a render after onClose
  await vi.waitFor(
    () => expect(seenState).toEqual({ linkResult: { status: "linked" }, linkKind: "TELEGRAM" }),
    { timeout: 8000 },
  );
  expect(onClose).toHaveBeenCalled();
  expect(checkAnswers).toHaveLength(0);
}, 15_000);

it("stops polling and shows the refusal once declined in the bot", async () => {
  checkAnswers = [
    Response.json({ detail: "declined", code: "DEEPLINK_DECLINED" }, { status: 400 }),
    Response.json({ result: null }),
  ];
  const onClose = vi.fn();
  await open(onClose);

  await vi.waitFor(() => expect(document.body.textContent).toContain("The link was canceled in Telegram"));
  expect(onClose).not.toHaveBeenCalled();
  // no poll after the refusal
  expect(checkAnswers).toHaveLength(1);
});

it("rides out a dropped connection instead of losing the confirmed link", async () => {
  checkAnswers = ["offline", Response.json({ result: { status: "linked" } })];
  const onClose = vi.fn();
  await open(onClose);

  // the navigation's state reaches the route a render after onClose
  await vi.waitFor(
    () => expect(seenState).toEqual({ linkResult: { status: "linked" }, linkKind: "TELEGRAM" }),
    { timeout: 8000 },
  );
  expect(onClose).toHaveBeenCalled();
}, 15_000);
