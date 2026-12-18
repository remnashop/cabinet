import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";
import { until } from "@shared/testing/until";

import { PlanWizardPage } from "./PlanWizardPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PLAN = {
  id: 3,
  name: "Pro",
  description: null,
  badge: null,
  type: "BOTH",
  traffic_limit_strategy: "NO_RESET",
  traffic_limit: 0,
  device_limit: 0,
  is_trial: false,
  order_index: 0,
  durations: [{ days: 30, order_index: 0, prices: [{ currency: "RUB", price: "100" }] }],
};
const QUOTE = {
  base_price: "100",
  change_credit: "0",
  change_credit_days: 0,
  plan_discount_percent: 0,
  discount_percent: 0,
  discount_source: "NONE",
  final_price: "100",
  currency: "RUB",
};
const YOOKASSA = { gateway_type: "YOOKASSA", currency: "RUB", method: null, name: "YooKassa", requires_email: false, asks_email: false };
const CARD = {
  saved_method_id: 5,
  gateway_type: "YOOKASSA",
  currency: "RUB",
  kind: "BANK_CARD",
  last4: "4444",
  expiry_month: 8,
  expiry_year: 2028,
  payment_method: null,
  requires_email: false,
  asks_email: false,
  recurring_available: false,
  recurring_required: false,
};

let methods: object;
let checkout: () => Response;
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/plans/catalog")) return Response.json({ items: [PLAN], total: 1, anchor_currency: "RUB" });
      if (url.includes("/checkout/methods")) return Response.json(methods);
      if (url.includes("/checkout/quote")) return Response.json(QUOTE);
      if (url.endsWith("/checkout")) return checkout();
      if (url.includes("/users/me")) return Response.json({ id: 1, email: "a@b.co" });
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

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/purchase/3?days=30"]}>
          <Routes>
            <Route path="/purchase/:planId" element={<PlanWizardPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
}
// "Pay " with the space: the stepper has a "Payment method" button
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text));

it("skips the only method's step on a backend without saved cards", async () => {
  methods = { items: [YOOKASSA] };
  await open();
  await until(() => expect(button("Pay ")).toBeDefined());
});

it("keeps the choice for one method and one card, the card first and picked", async () => {
  methods = { items: [YOOKASSA], saved_methods: [CARD] };
  await open();
  await until(() => expect(button("Card\u00a0••\u00a04444")).toBeDefined());
  const card = button("Card\u00a0••\u00a04444")!;
  expect(card.className).toContain("border-primary");
  expect(card.compareDocumentPosition(button("YooKassa")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("returns to the methods when the picked card is gone, never to another card by itself", async () => {
  methods = { items: [YOOKASSA], saved_methods: [CARD, { ...CARD, saved_method_id: 6, last4: "5555" }] };
  checkout = () => {
    methods = { items: [YOOKASSA], saved_methods: [{ ...CARD, saved_method_id: 6, last4: "5555" }] };
    return Response.json({ detail: "gone", code: "SAVED_METHOD_NOT_AVAILABLE" }, { status: 400 });
  };
  await open();
  await until(() => expect(button("Card\u00a0••\u00a04444")).toBeDefined());
  // taken as it stood, without a tap on the row
  await act(async () => button("Continue")!.click());
  await until(() => expect((button("Pay ") as HTMLButtonElement | undefined)?.disabled).toBe(false));
  await act(async () => button("Pay ")!.click());
  await until(() => expect(button("Continue")).toBeDefined());
  expect(button("Card\u00a0••\u00a04444")).toBeUndefined();
  expect(button("Card\u00a0••\u00a05555")).toBeDefined();
  // the summary slides out first
  await until(() => expect(button("Pay ")).toBeUndefined());
});
