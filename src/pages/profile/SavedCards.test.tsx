import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";
import { until } from "@shared/testing/until";

import { SavedCards } from "./SavedCards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD = {
  id: 5,
  kind: "BANK_CARD",
  last4: "4444",
  expiry_month: 8,
  expiry_year: 2028,
  one_tap: true,
  auto_renew_subscription_ids: [1, 2],
};
const SPARE = { ...CARD, id: 6, last4: "5555", expiry_month: null, expiry_year: null, auto_renew_subscription_ids: [] };

let cards: () => Response;
let remove: () => Response;
let fetchMock: ReturnType<typeof vi.fn>;
let client: QueryClient;
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  remove = () => new Response(null, { status: 204 });
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return remove();
    if (url.includes("/saved-methods/me")) return cards();
    return Response.json({ items: [{ id: 1, plan_name: "Pro" }, { id: 2, plan_name: "Basic" }], total: 2 });
  });
  vi.stubGlobal("fetch", fetchMock);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = () =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SavedCards />
      </QueryClientProvider>,
    ),
  );
// the dialog is a portal
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text));
const settled = () => until(() => expect(client.getQueryState(["saved-methods"])?.status).not.toBe("pending"));

it("shows nothing to a customer without cards", async () => {
  cards = () => Response.json({ items: [], total: 0 });
  await render();
  await settled();
  expect(container.innerHTML).toBe("");
});

it("shows nothing on a backend without saved cards", async () => {
  cards = () => Response.json({ detail: "Not Found" }, { status: 404 });
  await render();
  await settled();
  expect(container.innerHTML).toBe("");
});

it("lists each card with the subscriptions it renews", async () => {
  cards = () => Response.json({ items: [CARD, SPARE], total: 2 });
  await render();
  await until(() => expect(button("Saved card\u00a0••\u00a04444")?.textContent).toContain("auto-renewal: Pro, Basic"));
  // the long name above 360px, the short one below it
  expect(button("Saved card\u00a0••\u00a05555")?.textContent).toBe("Saved card\u00a0••\u00a05555Card\u00a0••\u00a05555");
});

it("names the subscriptions that lose auto-renewal, then removes the card and refreshes what used it", async () => {
  cards = () => Response.json({ items: [CARD], total: 1 });
  await render();
  await until(() => expect(button("Saved card\u00a0••\u00a04444")?.textContent).toContain("Pro, Basic"));
  client.setQueryData(["payment-methods"], {});
  client.setQueryData(["auto-renew", 1], {});
  await act(async () => button("Saved card\u00a0••\u00a04444")!.click());
  await until(() => expect(document.body.textContent).toContain("Auto-renewal will be turned off for: Pro, Basic."));
  // named once, in the title: the row behind the dialog holds the other two (its long and short name)
  expect(document.body.textContent).toContain("Unlink card\u00a0••\u00a04444?");
  expect(document.body.textContent?.split("••\u00a04444")).toHaveLength(4);
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

  cards = () => Response.json({ items: [], total: 0 });
  await act(async () => button("Unlink")!.click());
  await until(() => expect(container.innerHTML).toBe(""));
  const removal = fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE");
  expect(removal?.[0]).toMatch(/\/saved-methods\/me\/5$/);
  expect(client.getQueryState(["payment-methods"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["auto-renew", 1])?.isInvalidated).toBe(true);
});

it("says in the dialog why the card wasn't removed", async () => {
  cards = () => Response.json({ items: [SPARE], total: 1 });
  remove = () => Response.json({ detail: "x", code: "SAVED_METHOD_NOT_FOUND" }, { status: 404 });
  await render();
  await until(() => expect(button("Saved card\u00a0••\u00a05555")).toBeDefined());
  await act(async () => button("Saved card\u00a0••\u00a05555")!.click());
  await until(() => expect(button("Unlink")).toBeDefined());
  expect(document.body.textContent).not.toContain("Auto-renewal will be turned off");
  await act(async () => button("Unlink")!.click());
  await until(() => expect(document.body.textContent).toContain("This card has already been unlinked"));
});

it("names a method without digits in the dialog's text", async () => {
  cards = () => Response.json({ items: [{ ...SPARE, kind: "SBP", last4: null }], total: 1 });
  await render();
  await until(() => expect(button("SBP (saved)")).toBeDefined());
  await act(async () => button("SBP (saved)")!.click());
  await until(() => expect(document.body.textContent).toContain("Unlink the payment method?"));
  expect(document.body.textContent?.split("SBP (saved)")).toHaveLength(3);
});
