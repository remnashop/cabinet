import { expect, it } from "vitest";

import type { Quote } from "@entities/plan/api";

import { receiptAmounts } from "./receipt";

const quote = (over: Partial<Quote>): Quote => ({
  base_price: "5000",
  change_credit: "0",
  change_credit_days: 0,
  plan_discount_percent: 0,
  discount_percent: 0,
  discount_source: "NONE",
  final_price: "5000",
  currency: "RUB",
  ...over,
});

it("receiptAmounts takes the credit off before the promotion and the discount", () => {
  // 5000 − 3000 credit = 2000; −10% promotion = 1800; −10% discount = 1620
  expect(
    receiptAmounts(quote({ change_credit: "3000", plan_discount_percent: 10, discount_percent: 10, final_price: "1620" })),
  ).toEqual({ base: 5000, credit: 3000, payable: 2000, promo: 200, discount: 180, minRaise: 0, minOnly: false, final: 1620 });
});

it("receiptAmounts caps the credit at the price", () => {
  expect(receiptAmounts(quote({ base_price: "3000", change_credit: "5000", final_price: "0" }))).toEqual({
    base: 3000,
    credit: 3000,
    payable: 0,
    promo: 0,
    discount: 0,
    minRaise: 0,
    minOnly: false,
    final: 0,
  });
});

it("receiptAmounts puts the gateway's minimum on top of the discounted price", () => {
  // 330 − 80% discount = 66, raised to the gateway's 100
  expect(
    receiptAmounts(
      quote({ base_price: "330", discount_percent: 80, final_price: "100", min_amount_raise: "34" }),
    ),
  ).toMatchObject({ base: 330, discount: 264, minRaise: 34, minOnly: false, final: 100 });
});

it("receiptAmounts takes a minimum over the list price itself as the whole total", () => {
  // list price 50 under a 100 minimum: the backend raises the list price too
  expect(receiptAmounts(quote({ base_price: "100", final_price: "100", min_amount_raise: "50" }))).toMatchObject({
    minOnly: true,
    final: 100,
  });
});
