import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { PUBLIC_ACCESS, type PaymentMethod, type Plan } from "@entities/plan/api";
import "@shared/i18n";
import { until } from "@shared/testing/until";

import { MethodStep } from "./MethodStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const yookassa = { gateway_type: "YOOKASSA", currency: "RUB", requires_email: false, asks_email: true };
const METHODS = [
  { ...yookassa, method: "SBP", name: "СБП" },
  { ...yookassa, method: "BANK_CARD", name: "Карта" },
];
const plan = { id: 3, name: "Pro", durations: [{ days: 30, order_index: 0, prices: [{ currency: "RUB", price: "100" }] }] } as Plan;

afterEach(() => vi.unstubAllGlobals());

it("asks for split methods and hands over the picked YooKassa row with its method", async () => {
  const fetchMock = vi.fn(async (url: string) =>
    url.includes("/checkout/methods") ? Response.json({ items: METHODS }) : Response.json({ final_price: "100", currency: "RUB" }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const onSelect = vi.fn<(m: PaymentMethod) => void>();
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} onSelect={onSelect} />
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelectorAll("button")).toHaveLength(2));
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/checkout/methods?split_methods=true"))).toBe(true);

  const [sbp, card] = container.querySelectorAll("button");
  expect(sbp.textContent).toContain("СБП");
  expect(card.textContent).toContain("Карта");
  await act(async () => sbp.click());
  expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ method: "SBP" }));
  await act(async () => card.click());
  expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ method: "BANK_CARD" }));
  act(() => root.unmount());
});

it("marks only the recommended method", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("/checkout/methods")
        ? Response.json({ items: [{ ...METHODS[0], is_recommended: true }, METHODS[1]] })
        : Response.json({ final_price: "100", currency: "RUB" }),
    ),
  );
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} onSelect={vi.fn()} />
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelectorAll("button")).toHaveLength(2));

  const [sbp, card] = container.querySelectorAll("button");
  expect(sbp.querySelector("[data-recommended]")).not.toBeNull();
  expect(card.querySelector("[data-recommended]")).toBeNull();
  act(() => root.unmount());
});

it("prices each method with its own quote", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/checkout/methods")) return Response.json({ items: METHODS });
    const body = JSON.parse(String(init?.body)) as { payment_method?: string };
    return Response.json({ final_price: body.payment_method === "BANK_CARD" ? "103.5" : "100", currency: "RUB" });
  });
  vi.stubGlobal("fetch", fetchMock);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} onSelect={vi.fn()} />
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelectorAll("button")[1]?.textContent).toMatch(/103\.50/));

  const [sbp] = container.querySelectorAll("button");
  expect(sbp.textContent).not.toMatch(/103\.50/);
  act(() => root.unmount());
});

it("tags a method with its markup, and only that one", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/checkout/methods")) return Response.json({ items: METHODS });
      const body = JSON.parse(String(init?.body)) as { payment_method?: string };
      const card = body.payment_method === "BANK_CARD";
      return Response.json({
        final_price: card ? "103.5" : "100",
        currency: "RUB",
        method_markup_percent: card ? "3.50" : "0.00",
      });
    }),
  );
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} onSelect={vi.fn()} />
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelector("[data-method-markup]")).not.toBeNull());

  const [sbp, card] = container.querySelectorAll("button");
  expect(sbp.querySelector("[data-method-markup]")).toBeNull();
  expect(card.querySelector("[data-method-markup]")?.textContent).toBe("+3.5%");
  act(() => root.unmount());
});
