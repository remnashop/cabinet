import { useQueries, useQuery } from "@tanstack/react-query";

import { API_BASE, apiGet, apiPost } from "@shared/api/http";
import { isMiniApp } from "@shared/telegram";

export const emojiThumbnailUrl = (id: string) => `${API_BASE}/emoji-packs/thumbnails/${encodeURIComponent(id)}`;

export type PurchaseType = "NEW" | "RENEW" | "CHANGE";
export type DiscountSource = "NONE" | "PERSONAL" | "PURCHASE" | "LOYALTY";

export interface PlanPrice {
  currency: string;
  price: string;
  // the price with the plan's running promotion off it; null while there is none
  discounted_price?: string | null;
}

export interface PlanDuration {
  days: number;
  order_index: number;
  prices: PlanPrice[];
}

export interface Plan {
  id: number;
  name: string;
  description: string | null;
  // the description with Telegram's [glyph](emoji:id) markup kept; absent on older backends
  description_markup?: string | null;
  // shown on the plan card
  badge: "POPULAR" | "BEST_VALUE" | null;
  type: string;
  traffic_limit_strategy: string;
  // whole GB, 0 = unlimited
  traffic_limit: number;
  device_limit: number;
  is_trial: boolean;
  order_index: number;
  durations: PlanDuration[];
  // the promotion running now: 0 and null while there is none
  discount_percent?: number;
  discount_ends_at?: string | null;
  // a Telegram custom emoji and its plain glyph; absent on older backends
  icon_emoji_id?: string | null;
  icon_emoji_fallback?: string | null;
}

/** A YooKassa payment method the customer goes straight to; null on a row: the gateway's own page. */
export type PaymentMethodKind = "SBP" | "BANK_CARD" | "SBERPAY" | "TPAY" | "ALFA_PAY" | "YOO_MONEY";

export interface PaymentMethod {
  gateway_type: string;
  currency: string;
  /** one gateway may come as several rows, one per method; absent on older backends */
  method?: PaymentMethodKind | null;
  /** gateway-name from the shop's translations in the customer's language; absent on older backends */
  name?: string;
  requires_email: boolean;
  /** false: the shop sends its own email to the gateway, so the customer's isn't asked; absent on older backends */
  asks_email?: boolean;
  /** YooKassa can save the method for auto-renewal; absent on older backends */
  recurring_available?: boolean;
  /** the shop sells this method only with auto-renewal: no payment without the customer's consent */
  recurring_required?: boolean;
  /** the shop's one recommended method; absent on older backends */
  is_recommended?: boolean;
  /** the customer's saved card: charged by the checkout itself, with no payment page */
  saved_method_id?: number;
  card?: SavedCard;
}

/** What names a saved card; kind null: a method the backend has no name for. */
export interface SavedCard {
  kind: PaymentMethodKind | null;
  last4: string | null;
}

interface SavedMethodOffer extends SavedCard {
  saved_method_id: number;
  gateway_type: string;
  currency: string;
  // the method its price is quoted with
  payment_method: PaymentMethodKind | null;
  requires_email: boolean;
  asks_email: boolean;
  recurring_available: boolean;
  recurring_required: boolean;
}

interface PaymentMethodList {
  items: PaymentMethod[];
  // absent on older backends
  saved_methods?: SavedMethodOffer[];
}

const savedMethodRows = (data: PaymentMethodList): PaymentMethod[] =>
  (data.saved_methods ?? []).map(({ kind, last4, payment_method, ...offer }) => ({
    ...offer,
    method: payment_method,
    card: { kind, last4 },
  }));

/** terms_id fingerprints exactly this text */
export interface RecurringTerms {
  terms_id: string;
  summary: string;
  text: string;
  amount_limit: string;
  currency: string;
  duration_days: number;
}

/** What opens a plan the public catalog leaves out: a plan link's code, or the subscription being renewed.
    change_subscription_id: the subscription a change replaces, which its quote credits when both are unlimited. */
export interface PlanAccess {
  plan_code: string | null;
  renew_subscription_id: number | null;
  change_subscription_id: number | null;
}

export const PUBLIC_ACCESS: PlanAccess = { plan_code: null, renew_subscription_id: null, change_subscription_id: null };

export interface QuoteInput extends PlanAccess {
  plan_id: number;
  duration_days: number;
  currency: string;
  // the payment button the price is for: its method's markup is in; omitted: the price before one is picked
  gateway_type?: string;
  payment_method?: PaymentMethodKind;
}

/** A method row's quote input: same keys as the summary's, so both read one cache entry. */
export function methodQuoteInput(base: QuoteInput, method: PaymentMethod): QuoteInput {
  return {
    ...base,
    currency: method.currency,
    ...(method.gateway_type && { gateway_type: method.gateway_type }),
    ...(method.method && { payment_method: method.method }),
  };
}

export interface Quote {
  base_price: string;
  // a change between unlimited plans: what the old one was paid, off the price before any discount
  change_credit: string;
  // a change to a fixed-term plan: days added for the unused part of the old one
  change_credit_days: number;
  plan_discount_percent: number;
  discount_percent: number;
  discount_source: DiscountSource;
  final_price: string;
  currency: string;
  // already in the prices above, shown beside the method; absent on older backends
  method_markup_percent?: string;
  // already in final_price: what the gateway's minimum added on top; absent on older backends
  min_amount_raise?: string;
}

export interface CheckoutInput {
  plan_id: number;
  duration_days: number;
  currency: string;
  purchase_type: PurchaseType;
  // omitted only for an order that costs nothing: the backend records it without a gateway
  gateway_type?: string;
  // the chosen row's method; omitted: the gateway's own page
  payment_method?: PaymentMethodKind;
  // charge this saved card right away
  saved_method_id?: number;
  target_subscription_id?: number;
  plan_code?: string;
  customer_email?: string;
  legal_locale?: string;
  // the total shown to the customer: the backend refuses the order with PRICE_CHANGED if it moved
  expected_price?: string;
  // the customer's earlier unpaid order this one replaces: canceled, so it holds neither a slot nor the discount
  replaces_order_id?: number;
  // the customer ticked the auto-renewal box; without it no consent is recorded
  recurring_consent?: boolean;
  // the fingerprint of the terms the customer consented to
  recurring_terms_id?: string;
}

export interface PromocodeActivation {
  code: string;
  reward_type: "DURATION" | "TRAFFIC" | "DEVICES" | "SUBSCRIPTION" | "PERSONAL_DISCOUNT" | "PURCHASE_DISCOUNT";
  reward: number | null;
  reward_duration_days: number | null;
  reward_plan_id: number | null;
  reward_addon_id: number | null;
}

function catalogQuery(access: PlanAccess) {
  const params = new URLSearchParams();
  if (access.plan_code) params.set("plan_code", access.plan_code);
  if (access.renew_subscription_id !== null) params.set("renew_subscription_id", String(access.renew_subscription_id));
  const query = params.size ? `?${params}` : "";
  return {
    // what the request sends: a change asks for the same catalog as a new purchase
    queryKey: ["catalog", access.plan_code, access.renew_subscription_id],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      apiGet<{ items: Plan[]; total: number; anchor_currency: string }>(`/plans/catalog${query}`, signal),
  };
}

/** With a plan link's code: just the plan it opens; with a subscription to renew: the plan it renews into. */
export function useCatalogQuery(access: PlanAccess = PUBLIC_ACCESS, enabled = true) {
  return useQuery({ ...catalogQuery(access), enabled });
}

/** Each subscription's renewal catalog, on the same cache as useCatalogQuery. */
export function useRenewalCatalogQueries(subscriptionIds: number[]) {
  return useQueries({
    queries: subscriptionIds.map((id) => catalogQuery({ ...PUBLIC_ACCESS, renew_subscription_id: id })),
  });
}

/** The customer's saved cards first, then the shop's methods.
    Stars pay through the Mini App's invoice popup: outside Telegram the method can't be paid with, so it isn't one. */
export function usePaymentMethodsQuery() {
  return useQuery({
    queryKey: ["payment-methods"],
    queryFn: ({ signal }) => apiGet<PaymentMethodList>("/checkout/methods?split_methods=true", signal),
    select: (data) => ({
      items: [...savedMethodRows(data), ...data.items.filter((m) => isMiniApp() || m.gateway_type !== "TELEGRAM_STARS")],
    }),
  });
}

/** The price shown to the user always comes from here, never from a local calculation. */
const quoteQuery = (input: QuoteInput) => ({
  queryKey: ["quote", input],
  queryFn: ({ signal }: { signal: AbortSignal }) => apiPost<Quote, QuoteInput>("/checkout/quote", input, signal),
});

export function useQuoteQuery(input: QuoteInput | null) {
  return useQuery({
    ...quoteQuery(input ?? { plan_id: 0, duration_days: 0, currency: "", ...PUBLIC_ACCESS }),
    enabled: input !== null,
  });
}

/** One quote per input, on the same cache as useQuoteQuery: the method step's totals are the summary's. */
export function useQuoteQueries(inputs: QuoteInput[]) {
  return useQueries({ queries: inputs.map(quoteQuery) });
}

/** While payments are off: a Telegram message once they're back. */
export const joinPaymentWaitlist = () => apiPost<null, object>("/checkout/waitlist", {});

export function useRecurringTermsQuery(input: CheckoutInput | null) {
  return useQuery({
    queryKey: ["recurring-terms", input],
    enabled: input !== null,
    queryFn: ({ signal }) =>
      // prechecked: the box starts ticked, the customer may untick it; absent on older backends
      apiPost<{ terms: RecurringTerms | null; prechecked?: boolean }, CheckoutInput>(
        "/checkout/recurring-terms",
        input!,
        signal,
      ),
  });
}

export function createCheckout(body: CheckoutInput) {
  return apiPost<{ order_id: number; confirmation_url: string | null }, CheckoutInput>("/checkout", body);
}

/** The subscriptions a code's reward can go to, by the activation's own rule: not a trial, and active once it lands. */
export function usePromocodeTargetsQuery(code: string, enabled: boolean) {
  return useQuery({
    queryKey: ["promocode-targets", code],
    queryFn: ({ signal }) =>
      apiGet<{ subscription_ids: number[] }>(`/promocodes/targets?code=${encodeURIComponent(code)}`, signal),
    enabled,
  });
}

export function activatePromocode(body: { code: string; target_subscription_id?: number }) {
  return apiPost<PromocodeActivation, typeof body>("/promocodes/activations", body);
}

/** What opening a promocode by link did: applied it, or left the subscription choice to the customer. */
export interface PromocodeLinkResult {
  // CONFIRM: a reusable code, applied by the customer's own press
  outcome: "ACTIVATED" | "CHOOSE_TARGET" | "NO_TARGET" | "CONFIRM";
  promocode: PromocodeActivation;
}

export function activatePromocodeByLink(code: string) {
  return apiPost<PromocodeLinkResult, { code: string }>("/promocodes/actions/activate-by-link", { code });
}

/** An ad link's promocode; both null when the link carries none. */
export function activateAdLinkPromocode(code: string) {
  return apiPost<PromocodeLinkResult | { outcome: null; promocode: null }, { code: string }>(
    "/advertising/links/actions/activate-promocode",
    { code },
  );
}
