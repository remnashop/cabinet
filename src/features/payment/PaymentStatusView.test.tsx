import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";

import "@shared/i18n";

import { PaymentStatusView } from "./PaymentStatusView";
import type { usePaymentStatus } from "./usePaymentStatus";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = document.createElement("div");
const root = createRoot(container);

afterEach(() => act(() => root.render(null)));

it("leads home from a successful payment", async () => {
  const paid = { status: "paid", transaction: null, error: null, retry: () => {} } as unknown as ReturnType<typeof usePaymentStatus>;
  await act(async () =>
    root.render(
      <MemoryRouter>
        <PaymentStatusView {...paid} />
      </MemoryRouter>,
    ),
  );
  expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Connect", "Home"]);
});
