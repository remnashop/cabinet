import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it } from "vitest";

import type { Transaction } from "@entities/transaction/api";
import "@shared/i18n";

import { PaymentStatusView } from "./PaymentStatusView";
import type { PaymentStatus } from "./usePaymentStatus";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement("div");
const root = createRoot(container);

afterEach(() => act(() => root.render(null)));

function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

async function render(status: PaymentStatus, transaction?: Partial<Transaction>) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/payment/result?order_id=123"]}>
        <PaymentStatusView status={status} transaction={transaction as Transaction} retry={() => {}} support={<button>Support</button>} />
        <Location />
      </MemoryRouter>,
    ),
  );
  return [...container.querySelectorAll("button")];
}
const labels = (buttons: HTMLButtonElement[]) => buttons.map((b) => b.textContent);

it.each([
  ["NEW", null, 31, "/?sub=31", "is active"],
  ["RENEW", 17, 17, "/?sub=17", "is renewed"],
  // an older backend names no issued subscription
  ["CHANGE", 21, undefined, "/?sub=21", "Your plan is now"],
  ["NEW", null, undefined, "/", "is active"],
] as const)("leads from a paid %s order to its subscription", async (purchase_type, target, issued, destination, text) => {
  const buttons = await render("paid", {
    id: 123,
    plan_name: "Premium",
    purchase_type,
    target_subscription_id: target,
    fulfilled_subscription_id: issued,
  });
  expect(container.textContent).toContain(text);
  expect(labels(buttons)).toEqual(["Connect", "Home"]);
  await act(async () => buttons[0].click());
  expect(container.querySelector("output")?.textContent).toBe(destination);
});

it("promises no subscription and offers no buttons while it is being issued", async () => {
  expect(await render("issuing", { id: 123, plan_name: "Premium", purchase_type: "NEW" })).toEqual([]);
  expect(container.textContent).toContain("Please wait");
  expect(container.textContent).not.toContain("is active");
});

it("gives a long wait the order number and ways out", async () => {
  expect(labels(await render("delayed", { id: 123 }))).toEqual(["Home", "Support"]);
  expect(container.textContent).toContain("Order #123");
  expect(container.textContent).toContain("don’t need to pay again");
});
