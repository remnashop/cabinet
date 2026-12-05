import { describe, expect, it } from "vitest";

import { lacksRequiredEmail, type Me } from "./api";

const customer: Me = {
  id: 1,
  name: "Ann",
  email: null,
  role: "USER",
  telegram_id: null,
  username: null,
  language: "en",
  created_at: null,
  points: "0",
  bonus_days: 0,
  personal_discount: 0,
  purchase_discount: 0,
  loyalty_discount: 0,
};

describe("lacksRequiredEmail", () => {
  it("asks a customer without an email", () => {
    expect(lacksRequiredEmail(true, customer)).toBe(true);
  });

  it("never asks the site review account", () => {
    expect(lacksRequiredEmail(true, { ...customer, is_review_account: true })).toBe(false);
  });
});
