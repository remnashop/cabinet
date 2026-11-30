import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AutoRenewState } from "@entities/subscription/api";
import "@shared/i18n";
import { until } from "@shared/testing/until";

import { AutoRenewCard } from "./AutoRenewCard";

const TERMS = {
  terms_id: "b".repeat(64),
  summary: "Charges up to 100 RUB every 30 days",
  text: "Full renewal terms",
  amount_limit: "100",
  currency: "RUB",
  duration_days: 30,
};
const state = vi.hoisted(() => ({ current: null as AutoRenewState | null }));
const mutate = vi.hoisted(() => vi.fn());

vi.mock("@entities/subscription/api", () => ({
  useAutoRenewQuery: () => ({ data: state.current }),
  useSetAutoRenew: () => ({ mutate, isPending: false, error: null }),
}));
vi.mock("@entities/legal/api", () => ({ useLegalDocumentsQuery: () => ({ data: { items: [] } }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function base(overrides: Partial<AutoRenewState>): AutoRenewState {
  return {
    subscription_id: 7,
    terms: null,
    accepted_terms: null,
    enabled: false,
    available: false,
    customer_disabled: false,
    can_disable: false,
    paused: false,
    retrying: false,
    payment_pending: false,
    payment_in_flight: false,
    next_payment_at: null,
    next_retry_at: null,
    amount_limit: "100",
    currency: "RUB",
    duration_days: 30,
    last_error: null,
    ...overrides,
  };
}

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;

const button = (label: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;

beforeEach(() => {
  mutate.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AutoRenewCard", () => {
  it("shows nothing for a subscription without auto-renewal", async () => {
    state.current = base({});
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    expect(container.textContent).toBe("");
  });

  it("asks to keep auto-renewal before turning it off", async () => {
    state.current = base({ enabled: true, can_disable: true, accepted_terms: TERMS });
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    await act(async () => button("Turn off auto-renewal").click());
    await until(() => expect(document.body.textContent).toContain("access ends on"));
    expect(mutate).not.toHaveBeenCalled();
    await act(async () => button("Keep auto-renewal").click());
    expect(mutate).not.toHaveBeenCalled();
    await act(async () => button("Turn off auto-renewal").click());
    await until(() => expect(button("Turn off anyway")).toBeTruthy());
    await act(async () => button("Turn off anyway").click());
    expect(mutate).toHaveBeenCalledWith({ enabled: false }, expect.anything());
  });

  it("enables auto-renewal with the terms it showed, named beside the button", async () => {
    state.current = base({ available: true, terms: TERMS });
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    expect(container.textContent).toContain(TERMS.summary);
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    await act(async () => button("auto-renewal terms").click());
    await until(() => expect(document.body.textContent).toContain(TERMS.text));
    await act(async () => button("Turn on auto-renewal").click());
    expect(mutate).toHaveBeenCalledWith({ enabled: true, terms_id: TERMS.terms_id });
  });

  it("says a failed charge will be retried and can be paid by hand meanwhile", async () => {
    state.current = base({
      enabled: true,
      retrying: true,
      can_disable: true,
      last_error: "insufficient_funds",
      next_payment_at: "2026-11-29T14:54:00Z",
    });
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    expect(container.textContent).toContain("Auto-payment failed");
    expect(container.textContent).toContain("The bank declined the charge: insufficient funds on the card.");
    expect(container.textContent).toContain("Top up the card and we will try again on");
    expect(container.textContent).toContain("renew the subscription by hand");
    expect(container.textContent).not.toContain("Reason:");
  });

  it("says why auto-renewal is paused when the reason means something to the customer", async () => {
    state.current = base({ enabled: true, paused: true, can_disable: true, last_error: "insufficient_funds" });
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    expect(container.textContent).toContain("Reason: insufficient funds on the card.");
    state.current = base({ enabled: true, paused: true, can_disable: true, last_error: "shop_changed" });
    await act(async () => root.render(<AutoRenewCard subscriptionId={7} expiresAt="2026-12-19T10:00:00Z" />));
    expect(container.textContent).not.toContain("Reason:");
  });
});
