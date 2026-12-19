import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCheckout, type PaymentMethod, type Plan, type PlanAccess, type PurchaseType } from "@entities/plan/api";
import { ApiError } from "@shared/api/http";
import "@shared/i18n";
import { tick, until } from "@shared/testing/until";

import { StarsInvoiceError } from "@features/payment/start-payment";

import { SummaryStep } from "./SummaryStep";

const QUOTE = {
  base_price: "100",
  change_credit: "0",
  plan_discount_percent: 0,
  discount_percent: 0,
  discount_source: "NONE",
  final_price: "100",
  currency: "RUB",
};
const TERMS = {
  terms_id: "a".repeat(64),
  summary: "Charges up to 100 RUB every 30 days",
  text: "Full renewal terms",
  amount_limit: "100",
  currency: "RUB",
  duration_days: 30,
};
const fetchQuote = vi.hoisted(() => vi.fn());
const fetchTerms = vi.hoisted(() => vi.fn());

// vitest hoists these above the imports; the quote is a real query so invalidation can be observed
vi.mock("@entities/plan/api", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  const actual = await vi.importActual<Record<string, unknown>>("@entities/plan/api");
  return {
    methodQuoteInput: actual.methodQuoteInput,
    createCheckout: vi.fn(async () => ({ order_id: 1, confirmation_url: null })),
    useQuoteQuery: (input: object) => useQuery({ queryKey: ["quote", input], queryFn: fetchQuote }),
    useRecurringTermsQuery: (input: object | null) =>
      useQuery({ queryKey: ["recurring-terms", input], queryFn: fetchTerms, enabled: input !== null }),
  };
});
const account = vi.hoisted(() => ({ email: null, is_review_account: false }));
vi.mock("@entities/session/api", () => ({ useMeQuery: () => ({ data: account }) }));
// the wait itself (polling, the result screen) is its own; here only how the summary hands over and takes back
vi.mock("@features/payment/AwaitPaymentButton", () => ({
  AwaitPaymentButton: ({ orderId, onStop }: { orderId: number; onStop: (reason: string | null) => void }) => (
    <button type="button" onClick={() => onStop(null)}>
      waiting {orderId}
    </button>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const plan = { id: 3, name: "Pro" } as Plan;
let root: ReturnType<typeof createRoot>;
let container: HTMLElement;

// the wizard owns the typed email
function Harness(props: {
  method: PaymentMethod;
  type: PurchaseType;
  subId: number | null;
  access: PlanAccess;
  replacesOrderId: number | null;
  onCreated: () => Promise<number | null>;
}) {
  const [email, setEmail] = useState<string | null>(null);
  return <SummaryStep plan={plan} days={30} typedEmail={email} onEmailChange={setEmail} {...props} />;
}

async function render(
  type: PurchaseType,
  subId: number | null,
  requiresEmail = false,
  onCreated: () => Promise<number | null> = async () => null,
  access: PlanAccess = { plan_code: null, renew_subscription_id: type === "RENEW" ? subId : null, change_subscription_id: null },
  replacesOrderId: number | null = null,
  asksEmail = true,
  recurring: Partial<PaymentMethod> = {},
) {
  const method: PaymentMethod = {
    gateway_type: "YOOKASSA",
    currency: "RUB",
    requires_email: requiresEmail,
    asks_email: asksEmail,
    ...recurring,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Harness
          method={method}
          type={type}
          subId={subId}
          access={access}
          replacesOrderId={replacesOrderId}
          onCreated={onCreated}
        />
      </QueryClientProvider>,
    );
  });
}

// the first button under the form's last block: the legal links follow it
const payButton = () => container.querySelector<HTMLButtonElement>("form > div:last-child button")!;
const checkoutBody = () => vi.mocked(createCheckout).mock.calls[0][0];

beforeEach(() => {
  account.is_review_account = false;
  vi.mocked(createCheckout).mockClear();
  fetchQuote.mockReset().mockResolvedValue(QUOTE);
  fetchTerms.mockReset().mockResolvedValue({ terms: TERMS });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("SummaryStep", () => {
  it("hides the email card when the shop sends its own payment email", async () => {
    await render("NEW", null, false, undefined, undefined, null, false);
    await until(() => expect(payButton().disabled).toBe(false));
    expect(container.querySelector("#receipt-email")).toBeNull();
  });

  it("shows the email card to a customer without one", async () => {
    await render("NEW", null);
    await until(() => expect(container.querySelector("#receipt-email")).not.toBeNull());
  });

  it("sends legal_locale and links the offer when it is published", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ items: [{ kind: "OFFER", title: "Offer", body: "x", revision_id: 3 }], total: 1 })),
    );
    await render("NEW", null);
    await until(() => expect(container.textContent).toContain("By paying, you accept the Public offer"));
    const pay = [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Pay"))!;
    await until(() => expect((pay as HTMLButtonElement).disabled).toBe(false));
    await act(async () => pay.click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ legal_locale: "en" });
    vi.unstubAllGlobals();
  });

  it("sends the total it showed, so a moved price is refused", async () => {
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ expected_price: "100" });
  });

  it("sends the chosen row's method", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { method: "SBP" });
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ gateway_type: "YOOKASSA", payment_method: "SBP" });
  });

  it("sends no method for a row without one", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { method: null });
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).not.toHaveProperty("payment_method");
  });

  const CARD = { saved_method_id: 5, card: { kind: "BANK_CARD" as const, last4: "4444" } };

  it("charges the saved card with the total it showed and no consent nobody gave", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { ...CARD, recurring_available: true });
    await until(() => expect(payButton().disabled).toBe(false));
    // nothing after the tap names the card: the summary has to
    expect(container.textContent).toContain("Card\u00a0••\u00a04444");
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ saved_method_id: 5, expected_price: "100" });
    expect(checkoutBody()).not.toHaveProperty("recurring_consent");
  });

  it("sends one request for two taps on a saved card", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, CARD);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => {
      payButton().click();
      payButton().click();
    });
    expect(createCheckout).toHaveBeenCalledOnce();
  });

  it("says the bank declined the card, and lets the customer pay again", async () => {
    vi.mocked(createCheckout).mockRejectedValueOnce(new ApiError(409, "declined", "SAVED_METHOD_DECLINED"));
    await render("NEW", null, false, undefined, undefined, null, true, CARD);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(container.textContent).toContain("The bank declined the payment"));
    await until(() => expect(payButton().disabled).toBe(false));
  });

  it("sends no card for an ordinary method", async () => {
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).not.toHaveProperty("saved_method_id");
  });

  it("replaces the order an earlier pay created", async () => {
    await render("NEW", null, false, undefined, undefined, 5);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ replaces_order_id: 5 });
  });

  it("sends no target subscription for NEW", async () => {
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).not.toHaveProperty("target_subscription_id");
    expect(checkoutBody()).not.toHaveProperty("plan_code");
    expect(checkoutBody()).not.toHaveProperty("replaces_order_id");
  });

  it("quotes the chosen payment button, so its method's price is the one ordered", async () => {
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    expect(fetchQuote.mock.calls[0][0].queryKey[1]).toMatchObject({ gateway_type: "YOOKASSA", currency: "RUB" });
  });

  it("quotes and orders a link plan with its code", async () => {
    await render("NEW", null, false, undefined, { plan_code: "vip", renew_subscription_id: null, change_subscription_id: null });
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(fetchQuote.mock.calls[0][0].queryKey[1]).toMatchObject({ plan_code: "vip", renew_subscription_id: null, change_subscription_id: null });
    expect(checkoutBody()).toMatchObject({ plan_code: "vip" });
  });

  it("sends no legal_locale when the documents failed to load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).not.toHaveProperty("legal_locale");
    vi.unstubAllGlobals();
  });

  it.each(["RENEW", "CHANGE"] as const)("sends the target subscription for %s", async (type) => {
    await render(type, 9);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ purchase_type: type, target_subscription_id: 9 });
  });

  it("quotes a renewal for its subscription, as the backend prices a plan closed to new buyers", async () => {
    await render("RENEW", 9);
    await until(() => expect(fetchQuote).toHaveBeenCalled());
    expect(fetchQuote.mock.calls[0][0].queryKey[1]).toMatchObject({ renew_subscription_id: 9 });
  });

  it("creates one order for two taps in the same frame", async () => {
    await render("NEW", null);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => {
      payButton().click();
      payButton().click();
    });
    await until(() => expect(createCheckout).toHaveBeenCalled());
    // let a late second call surface, if there were one
    for (let i = 0; i < 5; i++) await tick();
    expect(createCheckout).toHaveBeenCalledTimes(1);
  });

  it("stays on the summary when the Stars invoice is cancelled, and Pay works again", async () => {
    await render("NEW", null, false, async () => {
      throw new StarsInvoiceError("cancelled");
    });
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(container.textContent).toContain("Payment cancelled"));
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalledTimes(2));
  });

  it("refetches the quote after a cancelled Stars invoice and holds Pay until it arrives", async () => {
    await render("NEW", null, false, async () => {
      throw new StarsInvoiceError("cancelled");
    });
    await until(() => expect(payButton().disabled).toBe(false));
    // a one-time discount may be spent by the attempt: the next total must come from a fresh quote
    let resolve!: (value: typeof QUOTE) => void;
    fetchQuote.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    await act(async () => payButton().click());
    await until(() => expect(fetchQuote).toHaveBeenCalledTimes(2));
    await until(() => expect(payButton().disabled).toBe(true));
    // and it stays held while the quote is in flight
    for (let i = 0; i < 5; i++) await tick();
    expect(payButton().disabled).toBe(true);
    await act(async () => resolve({ ...QUOTE, final_price: "120" }));
    await until(() => expect(payButton().disabled).toBe(false));
    expect(payButton().textContent).toContain("120");
  });

  it("waits for the Mini App's order on the button, and a tap on it brings Pay back", async () => {
    await render("NEW", null, false, async () => 7);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(payButton().textContent).toBe("waiting 7"));
    await act(async () => payButton().click());
    await until(() => expect(payButton().textContent).toContain("Pay"));
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalledTimes(2));
  });

  it("leads a Pay tap to a required email that's empty, and pays once it's typed", async () => {
    // jsdom has no Web Animations: the card's shake
    const animate = vi.fn();
    HTMLElement.prototype.animate = animate;
    await render("NEW", null, true);
    await until(() => expect(payButton().disabled).toBe(false));
    const input = container.querySelector("input")!;
    await act(async () => payButton().click());
    expect(createCheckout).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(animate).toHaveBeenCalledOnce();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "a@b.co");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.getAttribute("aria-invalid")).toBe("false");
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalledOnce());
  });
});

describe("SummaryStep auto-renewal", () => {
  it("lets the reviewer toggle the preview without creating recurring consent", async () => {
    account.is_review_account = true;
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: false, method: "SBP" });
    await until(() => expect(container.textContent).toContain("Auto-renewal preview"));
    const preview = [...container.querySelectorAll("button")].find((b) => b.textContent === "Auto-renewal preview")!;
    expect(container.textContent).toContain("Payment remains one-time");
    const off = preview.innerHTML;
    await act(async () => preview.click());
    expect(preview.innerHTML).not.toBe(off);
    await act(async () => preview.click());
    expect(preview.innerHTML).toBe(off);
    await act(async () => preview.click());
    expect(fetchTerms).not.toHaveBeenCalled();
    expect(createCheckout).not.toHaveBeenCalled();
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalledOnce());
    expect(checkoutBody()).not.toHaveProperty("recurring_consent");
    expect(checkoutBody()).not.toHaveProperty("recurring_terms_id");
  });

  it.each([
    [false, "YOOKASSA", "100"],
    [true, "TELEGRAM_STARS", "100"],
    [true, "YOOKASSA", "0"],
  ] as const)("hides preview for reviewer=%s, gateway=%s, total=%s", async (review, gateway, price) => {
    account.is_review_account = review;
    fetchQuote.mockResolvedValue({ ...QUOTE, final_price: price });
    await render("NEW", null, false, undefined, undefined, null, true, { gateway_type: gateway, recurring_available: false });
    await until(() => expect(payButton().disabled).toBe(false));
    expect(container.textContent).not.toContain("Auto-renewal preview");
  });

  it("keeps real terms for a reviewer when renewal is available", async () => {
    account.is_review_account = true;
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    expect(container.textContent).not.toContain("Auto-renewal preview");
  });

  // the full-width switch: "Turn on auto-renewal" while off, "Auto-renewal on" while on
  const consentToggle = () =>
    [...container.querySelectorAll("button")].find((b) => /Turn on auto-renewal|Auto-renewal on/.test(b.textContent ?? ""))!;
  const isOn = () => consentToggle().textContent!.includes("Auto-renewal on");

  it("starts unchecked and sends consent only once it is ticked", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => consentToggle().click());
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ recurring_consent: true, recurring_terms_id: TERMS.terms_id });
  });

  it("pays without consent when the customer leaves it off", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody().recurring_terms_id).toBeUndefined();
    expect(checkoutBody().recurring_consent).toBeUndefined();
  });

  it("names the terms beside the offer only while auto-renewal is on", async () => {
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    expect(container.textContent).not.toContain("auto-renewal terms");
    await act(async () => consentToggle().click());
    await until(() => expect(container.textContent).toContain("auto-renewal terms"));
  });

  it("starts ticked when the shop says so, and sends nothing once the customer unticks it", async () => {
    fetchTerms.mockResolvedValue({ terms: TERMS, prechecked: true });
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    await until(() => expect(isOn()).toBe(true));
    await act(async () => consentToggle().click());
    expect(isOn()).toBe(false);
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody().recurring_consent).toBeUndefined();
  });

  it("sends the shown terms when the shop's ticked box is left on", async () => {
    fetchTerms.mockResolvedValue({ terms: TERMS, prechecked: true });
    await render("NEW", null, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    await until(() => expect(payButton().disabled).toBe(false));
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalled());
    expect(checkoutBody()).toMatchObject({ recurring_consent: true, recurring_terms_id: TERMS.terms_id });
  });

  it("warns about nothing on a renewal: the title already says what happens", async () => {
    await render("RENEW", 9, false, undefined, undefined, null, true, { recurring_available: true });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    expect(container.querySelector(".text-warning")).toBeNull();
  });

  it("shakes the consent for a recurring-only method instead of paying, until the customer consents", async () => {
    const animate = vi.fn();
    HTMLElement.prototype.animate = animate;
    await render("NEW", null, false, undefined, undefined, null, true, {
      recurring_available: true,
      recurring_required: true,
    });
    await until(() => expect(container.textContent).toContain(TERMS.summary));
    await tick();
    await act(async () => payButton().click());
    expect(createCheckout).not.toHaveBeenCalled();
    expect(animate).toHaveBeenCalledOnce();
    await act(async () => consentToggle().click());
    await act(async () => payButton().click());
    await until(() => expect(createCheckout).toHaveBeenCalledOnce());
    expect(checkoutBody().recurring_consent).toBe(true);
  });
});
