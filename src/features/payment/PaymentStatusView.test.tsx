import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it } from "vitest";

import type { Transaction } from "@entities/transaction/api";
import "@shared/i18n";

import { PaymentStatusView } from "./PaymentStatusView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement("div");
const root = createRoot(container);

afterEach(() => act(() => root.render(null)));

function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

it.each([
  ["NEW", null, "/"],
  ["RENEW", 17, "/?sub=17"],
  ["CHANGE", 21, "/?sub=21"],
] as const)("shows the paid order and checks the right subscription for %s", async (type, target, destination) => {
  const transaction = { id: 123, plan_name: "Premium", purchase_type: type, target_subscription_id: target } as Transaction;
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/payment/result?order_id=123"]}>
        <PaymentStatusView status="paid" transaction={transaction} retry={() => {}} support={<button>Support</button>} />
        <Location />
      </MemoryRouter>,
    ),
  );
  expect(container.textContent).toContain("Order #123");
  expect(container.textContent).toContain("Premium");
  expect(container.textContent).toContain("may take a few minutes");
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.map((b) => b.textContent)).toEqual(["Check subscription", "Home", "Support"]);
  await act(async () => buttons[0].click());
  expect(container.querySelector("output")?.textContent).toBe(destination);
});

it("keeps the paid screen usable without order details or support", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <PaymentStatusView status="paid" retry={() => {}} />
      </MemoryRouter>,
    ),
  );
  expect(container.textContent).not.toContain("Order #");
  expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Check subscription", "Home"]);
});
