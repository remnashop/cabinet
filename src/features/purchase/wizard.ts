import type { TFunction } from "i18next";

import { PUBLIC_ACCESS, type PaymentMethod, type PaymentMethodKind, type Plan, type PlanAccess, type PurchaseType, type Quote, type SavedCard } from "@entities/plan/api";
import { formatGb } from "@shared/lib/format";
import { LINK_CODE } from "@shared/lib/link-code";

/** RENEW/CHANGE only make sense for a subscription; anything else is a plain purchase.
    access: the renewed subscription for RENEW; a plan link's code (the bot's plan_<code>) for a new purchase or a
    change (a customer at the subscription cap followed the link). */
export function parseWizardParams(search: URLSearchParams): {
  type: PurchaseType;
  subId: number | null;
  access: PlanAccess;
} {
  const type = search.get("type");
  const subId = Number(search.get("sub"));
  const code = search.get("code");
  const plan_code = code && LINK_CODE.test(code) ? code : null;
  if ((type === "RENEW" || type === "CHANGE") && Number.isInteger(subId) && subId > 0) {
    return {
      type,
      subId,
      access: {
        ...PUBLIC_ACCESS,
        plan_code: type === "CHANGE" ? plan_code : null,
        renew_subscription_id: type === "RENEW" ? subId : null,
        change_subscription_id: type === "CHANGE" ? subId : null,
      },
    };
  }
  return { type: "NEW", subId: null, access: { ...PUBLIC_ACCESS, plan_code } };
}

/** The plan change of a subscription; a plan link's code goes along, so its plan is the one offered. */
export function changePath(subId: number, code: string | null): string {
  return `/purchase?type=CHANGE&sub=${subId}${code ? `&code=${code}` : ""}`;
}

/** The renewal of a subscription on its own plan. */
export function renewPath(sub: { id: number; plan_id: number }): string {
  return `/purchase/${sub.plan_id}?type=RENEW&sub=${sub.id}`;
}

/** Which "what happens to your subscription" text a plan change shows, from what the quote credits: an unlimited
    one's payment off the price, or days on a fixed term. */
export function typeNoticeKey(
  quote: Pick<Quote, "change_credit" | "change_credit_days">,
): "CHANGE" | "CHANGE_CREDIT" | "CHANGE_NO_CARRY" {
  if (Number(quote.change_credit) > 0) return "CHANGE_CREDIT";
  return quote.change_credit_days > 0 ? "CHANGE" : "CHANGE_NO_CARRY";
}

/** The wizard's address for buying a plan again, e.g. after a failed payment: same plan, duration and subscription. */
export function retryPath(tx: { plan_id: number; duration_days: number; purchase_type: PurchaseType; target_subscription_id: number | null }): string {
  const params = new URLSearchParams({ days: String(tx.duration_days) });
  if (tx.purchase_type !== "NEW" && tx.target_subscription_id !== null) {
    params.set("type", tx.purchase_type);
    params.set("sub", String(tx.target_subscription_id));
  }
  return `/purchase/${tx.plan_id}?${params.toString()}`;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** 365 → 1 year, 90 → 3 months, 7 → 7 days. */
export function durationUnit(days: number): {
  unit: "forever" | "years" | "months" | "days";
  count: number;
} {
  if (days === 0) return { unit: "forever", count: 0 };
  if (days % 365 === 0) return { unit: "years", count: days / 365 };
  if (days % 30 === 0) return { unit: "months", count: days / 30 };
  return { unit: "days", count: days };
}

/** The period in words: "1 год", "3 месяца", "7 дней". */
export function durationLabel(days: number, t: TFunction): string {
  const { unit, count } = durationUnit(days);
  return t(`purchase.${unit}`, { count });
}

/** A plan's traffic and devices in words; 0 is unlimited. */
export function planLimits(plan: Plan, t: TFunction, locale: string): [traffic: string, devices: string] {
  return [
    plan.traffic_limit === 0 ? t("purchase.trafficUnlimited") : t("purchase.trafficAmount", { amount: formatGb(plan.traffic_limit, locale) }),
    plan.device_limit === 0 ? t("purchase.devicesUnlimited") : t("purchase.devices", { count: plan.device_limit }),
  ];
}

/** No method: a free order, or none offered (a Mini App where the shop sells nothing for Stars). The order goes without
 *  one, and the backend records a free one in the anchor currency itself; a paid one stops at the summary. */
export function freeOrderMethod(currency: string): PaymentMethod {
  return { gateway_type: "", currency, requires_email: false, asks_email: false };
}

/** A gateway's name from the locale (the bot's gateway-name list); one it doesn't know yet, "Capitalized".
 *  null: a free order, paid through no gateway. */
export function gatewayLabel(type: string | null, t: TFunction): string {
  if (!type) return t("gateways.free");
  return t(`gateways.${type}`, { defaultValue: type.charAt(0) + type.slice(1).toLowerCase() });
}

/** "Card •• 4444"; without digits it says it's the saved one, or it would read like the ordinary row. */
export function savedCardLabel({ kind, last4 }: SavedCard, t: TFunction): string {
  if (!kind) return t("savedCards.unnamed");
  const name = kind === "BANK_CARD" ? t("savedCards.card") : t(`paymentMethods.${kind}`);
  // no-break: the label wraps as one piece
  return last4 ? `${name}\u00a0••\u00a0${last4}` : t("savedCards.unnumbered", { name });
}

/** What the shop calls a checkout method; the gateway's own name on an older backend. */
export function methodLabel(method: PaymentMethod, t: TFunction): string {
  if (method.card) return savedCardLabel(method.card, t);
  return method.name || gatewayLabel(method.gateway_type, t);
}

/** What the method step starts on: the saved card paid with last (the API lists it first), the recommended method, else the first one; only one priced for the duration. */
export function defaultMethod(methods: PaymentMethod[], prices: { currency: string }[]): PaymentMethod | null {
  const priced = methods.filter((m) => prices.some((p) => p.currency === m.currency));
  return priced.find((m) => m.card) ?? priced.find((m) => m.is_recommended) ?? priced[0] ?? null;
}

/** Auto-renewal can't be set up for a trial or an unlimited duration, so a method sold only with it can't pay for them. */
export function canPayWith(method: PaymentMethod, plan: Pick<Plan, "is_trial"> | undefined, days: number | null): boolean {
  return !method.recurring_required || !(plan?.is_trial || days === 0);
}

/** A checkout row's identity: one gateway may come as several rows, one per method and one per saved card. */
export function methodKey(method: PaymentMethod): string {
  return `${method.gateway_type}-${method.method ?? ""}-${method.currency}${method.saved_method_id ? `-${method.saved_method_id}` : ""}`;
}

/** How an order was paid: its method when known, otherwise its gateway. */
export function paidWithLabel(tx: { gateway_type: string | null; payment_method?: PaymentMethodKind | null }, t: TFunction): string {
  return tx.payment_method ? t(`paymentMethods.${tx.payment_method}`) : gatewayLabel(tx.gateway_type, t);
}

/** ?days= of "buy again": 0 is unlimited, so a missing or broken value is null, never 0. */
export function parseDaysParam(search: URLSearchParams): number | null {
  const raw = search.get("days");
  const days = raw ? Number(raw) : NaN;
  return Number.isInteger(days) && days >= 0 ? days : null;
}

/** Navigation state of a return to the catalog from the wizard: the customer already answered the renewal question. */
export const RENEWAL_ASKED = { renewalAsked: true };

/** Navigation state of a plan change opened by "buy" at the subscription cap: it says why, and the wizard keeps it
    on the way back. */
export const LIMIT_REACHED = { limitReached: true };
