import { expect, it } from "vitest";

import { paymentLogo } from "@entities/plan/gateway-logos";

it("a method with its own mark shows it, a card shows the gateway's", () => {
  const gateway = paymentLogo("YOOKASSA");
  for (const method of ["SBP", "SBERPAY", "TPAY", "ALFA_PAY", "YOO_MONEY"]) {
    expect(paymentLogo("YOOKASSA", method)).not.toBe(gateway);
  }
  expect(paymentLogo("YOOKASSA", "BANK_CARD")).toBe(gateway);
  expect(paymentLogo("YOOKASSA", null)).toBe(gateway);
});
