import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { PUBLIC_ACCESS, type PaymentMethod, type Plan } from "@entities/plan/api";
import { defaultMethod } from "@features/purchase/wizard";
import i18n from "@shared/i18n";
import { until } from "@shared/testing/until";

import { MemoryRouter } from "react-router";

import { MethodStep } from "./MethodStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const yookassa = { gateway_type: "YOOKASSA", currency: "RUB", requires_email: false, asks_email: true };
const METHODS = [
  { ...yookassa, method: "SBP", name: "СБП" },
  { ...yookassa, method: "BANK_CARD", name: "Карта" },
];
const plan = { id: 3, name: "Pro", durations: [{ days: 30, order_index: 0, prices: [{ currency: "RUB", price: "100" }] }] } as Plan;

afterEach(() => vi.unstubAllGlobals());

// the method rows; the two buttons under them go back and on
const rows = (container: HTMLElement) => [...container.querySelectorAll<HTMLButtonElement>("button")].slice(0, -2);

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
        <MemoryRouter>
          <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} selected={null} onSelect={onSelect} onNext={vi.fn()} onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(rows(container)).toHaveLength(2));
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/checkout/methods?split_methods=true"))).toBe(true);

  const [sbp, card] = rows(container);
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
        <MemoryRouter>
          <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} selected={null} onSelect={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(rows(container)).toHaveLength(2));

  const [sbp, card] = rows(container);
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
        <MemoryRouter>
          <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} selected={null} onSelect={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(rows(container)[1]?.textContent).toMatch(/103\.50/));

  const [sbp] = rows(container);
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
        <MemoryRouter>
          <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} selected={null} onSelect={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelector("[data-method-markup]")).not.toBeNull());

  const [sbp, card] = rows(container);
  expect(sbp.querySelector("[data-method-markup]")).toBeNull();
  expect(card.querySelector("[data-method-markup]")?.textContent).toBe("+3.5%");
  act(() => root.unmount());
});

it("starts on the recommended method, else the first one with a price", () => {
  const sbp = METHODS[0] as PaymentMethod;
  const card = { ...METHODS[1], is_recommended: true } as PaymentMethod;
  const stars = { gateway_type: "TELEGRAM_STARS", currency: "XTR", is_recommended: true } as PaymentMethod;
  const rub = [{ currency: "RUB" }];
  expect(defaultMethod([sbp, card], rub)).toBe(card);
  expect(defaultMethod([sbp, METHODS[1] as PaymentMethod], rub)).toBe(sbp);
  // a recommended method the duration has no price in isn't one to start on
  expect(defaultMethod([stars, sbp], rub)).toBe(sbp);
  expect(defaultMethod([stars], rub)).toBeNull();
});

it("marks the picked row, and goes on only from the button", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/checkout/methods")) return Response.json({ items: METHODS });
      const body = JSON.parse(String(init?.body)) as { payment_method?: string };
      return Response.json({ final_price: body.payment_method === "BANK_CARD" ? "103.5" : "100", currency: "RUB" });
    }),
  );
  const onSelect = vi.fn<(m: PaymentMethod) => void>();
  const onNext = vi.fn();
  const onBack = vi.fn();
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <MethodStep
            plan={plan}
            days={30}
            access={PUBLIC_ACCESS}
            selected={METHODS[1] as PaymentMethod}
            onSelect={onSelect}
            onNext={onNext}
            onBack={onBack}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  const next = () => [...container.querySelectorAll<HTMLButtonElement>("button")].at(-1)!;
  await until(() => expect(rows(container)[1]?.textContent).toMatch(/103\.50/));
  expect(next().textContent).toBe(i18n.t("common.continue"));
  const [sbp, card] = rows(container);
  expect(card.className).toContain("border-primary");
  expect(sbp.className).not.toContain("border-primary");

  await act(async () => sbp.click());
  expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ method: "SBP" }));
  expect(onNext).not.toHaveBeenCalled();
  await act(async () => next().click());
  expect(onNext).toHaveBeenCalledOnce();
  await act(async () => container.querySelector<HTMLButtonElement>("button[data-back]")!.click());
  expect(onBack).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

it("labels a total the gateway's minimum raised, and only that one", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/checkout/methods")) return Response.json({ items: METHODS });
      const body = JSON.parse(String(init?.body)) as { payment_method?: string };
      const card = body.payment_method === "BANK_CARD";
      return Response.json({ final_price: card ? "150" : "100", currency: "RUB", min_amount_raise: card ? "50" : "0" });
    }),
  );
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <MethodStep plan={plan} days={30} access={PUBLIC_ACCESS} selected={null} onSelect={vi.fn()} onNext={vi.fn()} onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(container.querySelector("[data-min-amount]")).not.toBeNull());

  const [sbp, card] = rows(container);
  expect(sbp.querySelector("[data-min-amount]")).toBeNull();
  expect(card.querySelector("[data-min-amount]")).not.toBeNull();
  act(() => root.unmount());
});
