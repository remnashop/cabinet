import { expect, it } from "vitest";

import { PUBLIC_ACCESS } from "@entities/plan/api";
import i18n from "@shared/i18n";

import {
  durationUnit,
  freeOrderMethod,
  gatewayLabel,
  defaultMethod,
  methodKey,
  methodLabel,
  paidWithLabel,
  isValidEmail,
  parseDaysParam,
  changePath,
  renewPath,
  parseWizardParams,
  retryPath,
  typeNoticeKey,
} from "./wizard";

const NEW = { type: "NEW", subId: null, access: PUBLIC_ACCESS };

it("parseWizardParams reads RENEW/CHANGE with a subscription id; RENEW opens the plan it renews", () => {
  expect(parseWizardParams(new URLSearchParams("?type=RENEW&sub=5"))).toEqual({
    type: "RENEW",
    subId: 5,
    access: { plan_code: null, renew_subscription_id: 5, change_subscription_id: null },
  });
  // a change quotes with the subscription it replaces, for an unlimited one's credit
  expect(parseWizardParams(new URLSearchParams("?type=CHANGE&sub=7"))).toEqual({
    type: "CHANGE",
    subId: 7,
    access: { ...PUBLIC_ACCESS, change_subscription_id: 7 },
  });
});

it("parseWizardParams falls back to NEW without a subscription or with an unknown type", () => {
  expect(parseWizardParams(new URLSearchParams("?type=RENEW"))).toEqual(NEW);
  expect(parseWizardParams(new URLSearchParams("?type=CHANGE&sub=abc"))).toEqual(NEW);
  expect(parseWizardParams(new URLSearchParams("?type=GIFT&sub=5"))).toEqual(NEW);
  expect(parseWizardParams(new URLSearchParams(""))).toEqual(NEW);
});

it("parseWizardParams takes a plan link's code for a new purchase or a change, not a renewal", () => {
  expect(parseWizardParams(new URLSearchParams("?code=Vip_2-x"))).toEqual({
    ...NEW,
    access: { ...PUBLIC_ACCESS, plan_code: "Vip_2-x" },
  });
  expect(parseWizardParams(new URLSearchParams("?type=CHANGE&sub=7&code=vip")).access).toEqual({
    ...PUBLIC_ACCESS,
    plan_code: "vip",
    change_subscription_id: 7,
  });
  expect(parseWizardParams(new URLSearchParams("?type=RENEW&sub=5&code=vip")).access.plan_code).toBeNull();
  expect(parseWizardParams(new URLSearchParams("?code=a%20b"))).toEqual(NEW);
  expect(parseWizardParams(new URLSearchParams(`?code=${"a".repeat(65)}`))).toEqual(NEW);
});

it("isValidEmail wants x@y.z without spaces", () => {
  expect(isValidEmail("a@b.c")).toBe(true);
  expect(isValidEmail("a@b")).toBe(false);
  expect(isValidEmail(" a@b.c")).toBe(false);
  expect(isValidEmail("a b@c.d")).toBe(false);
});

it("durationUnit prefers years, then months, then days", () => {
  expect(durationUnit(365)).toEqual({ unit: "years", count: 1 });
  expect(durationUnit(90)).toEqual({ unit: "months", count: 3 });
  expect(durationUnit(7)).toEqual({ unit: "days", count: 7 });
});

it("names gateways from the locale, an unknown one Capitalized", () => {
  const t = i18n.getFixedT("ru");
  expect(gatewayLabel("YOOKASSA", t)).toBe("YooKassa");
  expect(gatewayLabel("TELEGRAM_STARS", t)).toBe("Telegram Stars");
  expect(gatewayLabel("NEWPAY", t)).toBe("Newpay");
});

it("names a method as the shop does, its gateway on an older backend", () => {
  const t = i18n.getFixedT("ru");
  const method = { gateway_type: "YOOKASSA", currency: "RUB", requires_email: false };
  expect(methodLabel({ ...method, name: "Карта / СБП" }, t)).toBe("Карта / СБП");
  expect(methodLabel(method, t)).toBe("YooKassa");
  expect(methodLabel(freeOrderMethod("RUB"), t)).toBe(t("gateways.free"));
});

it("keeps two methods of one gateway apart", () => {
  const row = { gateway_type: "YOOKASSA", currency: "RUB", requires_email: false };
  expect(methodKey({ ...row, method: "SBP" })).not.toBe(methodKey({ ...row, method: "BANK_CARD" }));
  expect(methodKey({ ...row, method: null })).toBe(methodKey(row));
});

const savedCard = {
  gateway_type: "YOOKASSA",
  currency: "RUB",
  requires_email: false,
  method: null,
  saved_method_id: 5,
  card: { kind: "BANK_CARD" as const, last4: "4444" },
};

it("tells a saved card's row from the gateway's own and from another card's", () => {
  const { saved_method_id: _, card: __, ...gateway } = savedCard;
  expect(methodKey(savedCard)).not.toBe(methodKey(gateway));
  expect(methodKey(savedCard)).not.toBe(methodKey({ ...savedCard, saved_method_id: 6 }));
});

it("names a saved card by its kind and last digits", () => {
  const t = i18n.getFixedT("ru");
  expect(methodLabel(savedCard, t)).toBe("Карта\u00a0••\u00a04444");
  // without digits it must not read like the ordinary row
  expect(methodLabel({ ...savedCard, card: { kind: "SBP", last4: null } }, t)).toBe("СБП (сохранено)");
  expect(methodLabel({ ...savedCard, card: { kind: null, last4: null } }, t)).toBe("Сохранённый способ");
});

it("starts on the saved card, ahead of the recommended method", () => {
  const sbp = { ...savedCard, saved_method_id: undefined, card: undefined, is_recommended: true };
  expect(defaultMethod([savedCard, sbp], [{ currency: "RUB" }])).toBe(savedCard);
});

it("names how an order was paid: its method, else its gateway", () => {
  const t = i18n.getFixedT("ru");
  expect(paidWithLabel({ gateway_type: "YOOKASSA", payment_method: "SBP" }, t)).toBe("СБП");
  expect(paidWithLabel({ gateway_type: "YOOKASSA", payment_method: null }, t)).toBe("YooKassa");
  expect(paidWithLabel({ gateway_type: null }, t)).toBe(t("gateways.free"));
});

it("retryPath reopens the same plan and duration, a renewal or change for its subscription", () => {
  const tx = { plan_id: 2, duration_days: 30, purchase_type: "NEW" as const, target_subscription_id: null };
  expect(retryPath(tx)).toBe("/purchase/2?days=30");
  expect(retryPath({ ...tx, purchase_type: "RENEW", target_subscription_id: 5 })).toBe("/purchase/2?days=30&type=RENEW&sub=5");
  expect(parseWizardParams(new URLSearchParams("days=30&type=CHANGE&sub=5")).type).toBe("CHANGE");
});

it("durationUnit reads 0 days as forever", () => {
  expect(durationUnit(0)).toEqual({ unit: "forever", count: 0 });
});

it("typeNoticeKey says what a change carries over, from what the quote credits", () => {
  const quote = (change_credit: string, change_credit_days: number) => ({ change_credit, change_credit_days });

  expect(typeNoticeKey(quote("0", 109))).toBe("CHANGE");
  expect(typeNoticeKey(quote("500.00", 0))).toBe("CHANGE_CREDIT");
  expect(typeNoticeKey(quote("0", 0))).toBe("CHANGE_NO_CARRY");
});

it("parseDaysParam keeps 0 (unlimited) and drops a missing or broken value", () => {
  expect(parseDaysParam(new URLSearchParams("?days=0"))).toBe(0);
  expect(parseDaysParam(new URLSearchParams("?days=30"))).toBe(30);
  expect(parseDaysParam(new URLSearchParams(""))).toBeNull();
  expect(parseDaysParam(new URLSearchParams("?days="))).toBeNull();
  expect(parseDaysParam(new URLSearchParams("?days=abc"))).toBeNull();
});

it("renewPath opens the plan of the subscription", () => {
  expect(renewPath({ id: 7, plan_id: 3 })).toBe("/purchase/3?type=RENEW&sub=7");
});

it("changePath keeps a plan link's code", () => {
  expect(changePath(7, null)).toBe("/purchase?type=CHANGE&sub=7");
  expect(changePath(7, "vip")).toBe("/purchase?type=CHANGE&sub=7&code=vip");
});
