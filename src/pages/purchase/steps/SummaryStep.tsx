import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { CreditCard, RefreshCw, Square, SquareCheck, Star } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import {
  createCheckout,
  methodQuoteInput,
  useQuoteQuery,
  useRecurringTermsQuery,
  type CheckoutInput,
  type PaymentMethod,
  type Plan,
  type PlanAccess,
  type PurchaseType,
} from "@entities/plan/api";
import { useShownLegalLocale } from "@entities/legal/api";
import { LegalNotice } from "@entities/legal/LegalNotice";
import { useMeQuery } from "@entities/session/api";
import { AwaitPaymentButton } from "@features/payment/AwaitPaymentButton";
import { StarsInvoiceError, UnsafePaymentUrlError } from "@features/payment/start-payment";
import { isValidEmail, methodLabel, typeNoticeKey } from "@features/purchase/wizard";
import { getErrorMessage } from "@shared/api/http";
import { formatMoney } from "@shared/lib/format";
import { haptic } from "@shared/telegram";
import { Button } from "@shared/ui/Button";
import { Card } from "@shared/ui/Card";
import { Input } from "@shared/ui/Input";
import { FormError } from "@shared/ui/FormError";
import { OptionRow } from "@shared/ui/OptionRow";
import { PulseButton } from "@shared/ui/PulseButton";
import { Skeleton } from "@shared/ui/Skeleton";

import { NoMethods } from "./MethodStep";

type CheckoutResult = Awaited<ReturnType<typeof createCheckout>>;

export function SummaryStep({
  plan,
  days,
  method,
  type,
  subId,
  access,
  typedEmail,
  onEmailChange,
  replacesOrderId,
  onCreated,
}: {
  plan: Plan;
  days: number;
  method: PaymentMethod;
  type: PurchaseType;
  subId: number | null;
  access: PlanAccess;
  /** owned by the wizard so a step back and forth keeps what was typed */
  typedEmail: string | null;
  onEmailChange: (value: string) => void;
  replacesOrderId: number | null;
  /** opens the payment; resolves to the order to wait for here (the Mini App), null when the page moved on */
  onCreated: (result: CheckoutResult) => Promise<number | null>;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const me = useMeQuery();
  // the total always comes from the backend's quote, never from the catalog prices
  const quote = useQuoteQuery(
    methodQuoteInput({ plan_id: plan.id, duration_days: days, currency: method.currency, ...access }, method),
  );
  const queryClient = useQueryClient();
  // the Mini App's order paid beside it: the button waits for it; why the last wait ended, if not by a tap
  const [awaited, setAwaited] = useState<number | null>(null);
  const [stopReason, setStopReason] = useState<string | null>(null);
  const checkout = useMutation({
    mutationFn: createCheckout,
    onSuccess: async (result) => setAwaited(await onCreated(result)),
    // an attempt may spend a one-time discount: the next total must come from a fresh quote,
    // and terms refused as changed must be shown again before a new tick
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["quote"] });
      void queryClient.invalidateQueries({ queryKey: ["recurring-terms"] });
      // a refused card may be no longer offered
      if (method.card) void queryClient.invalidateQueries({ queryKey: ["payment-methods"] });
    },
  });
  // null until the user types: the field follows me.email even if it loads after mount
  const email = (typedEmail ?? me.data?.email ?? "").trim();
  const emailInvalid = email !== "" && !isValidEmail(email);
  const emailOk = email ? !emailInvalid : !method.requires_email;
  const amount = quote.data ? formatMoney(quote.data.final_price, quote.data.currency, locale) : null;

  const legal = useShownLegalLocale();

  const selection: CheckoutInput = {
    plan_id: plan.id,
    duration_days: days,
    currency: method.currency,
    purchase_type: type,
    ...(method.gateway_type && { gateway_type: method.gateway_type }),
    ...(method.method && { payment_method: method.method }),
    ...(method.saved_method_id && { saved_method_id: method.saved_method_id }),
    ...(legal && { legal_locale: legal }),
    ...(subId !== null && { target_subscription_id: subId }),
    ...(access.plan_code && { plan_code: access.plan_code }),
  };
  const recurring = useRecurringTermsQuery(method.recurring_available ? selection : null);
  const terms = recurring.data?.terms ?? null;
  const showPreview = me.data?.is_review_account === true &&
    method.gateway_type === "YOOKASSA" && method.recurring_available === false &&
    !method.recurring_required && !method.card && method.saved_method_id == null &&
    !!quote.data && Number(quote.data.final_price) > 0;
  // a tick accepts only the terms it was given, not ones shown later; a box the shop starts ticked
  // follows the terms shown until the customer unticks it
  const [consentedTo, setConsentedTo] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  const consented = terms !== null && (consentedTo === terms.terms_id || (!!recurring.data?.prechecked && !declined));
  const setConsent = (checked: boolean) => {
    setDeclined(!checked);
    setConsentedTo(checked && terms ? terms.terms_id : null);
  };
  const consentRequired = !!method.recurring_required && !!quote.data && Number(quote.data.final_price) > 0;

  // isPending only lands on the next render: two taps in one frame would create two orders
  const inFlight = useRef(false);
  const pay = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    haptic();
    setStopReason(null);
    checkout.mutate(
      {
        ...selection,
        ...(quote.data && { expected_price: quote.data.final_price }),
        ...(email && { customer_email: email }),
        ...(replacesOrderId !== null && { replaces_order_id: replacesOrderId }),
        ...(consented && terms && { recurring_consent: true, recurring_terms_id: terms.terms_id }),
      },
      { onError: () => (inFlight.current = false) },
    );
  };
  // back to "pay": a new tap opens a new order
  const stopWaiting = useCallback(
    (reason: string | null) => {
      setAwaited(null);
      setStopReason(reason);
      checkout.reset();
      inFlight.current = false;
    },
    [checkout],
  );

  // isSuccess too: the page is leaving for the gateway, a second click would open a second order
  const ready = awaited === null && !!quote.data && !quote.isFetching && !checkout.isPending && !checkout.isSuccess;
  const consentMissing = consentRequired && !consented;
  const canPay = ready && emailOk && !consentMissing;

  // what the customer still owes (the email, then the consent): Pay looks off but a tap shakes that card, a disabled
  // button only went silent
  const emailCardRef = useRef<HTMLDivElement>(null);
  const consentCardRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [emailAsked, setEmailAsked] = useState(false);
  const [consentAsked, setConsentAsked] = useState(false);
  const shake = (card: HTMLDivElement | null) => {
    if (!reduced) {
      card?.animate([0, -6, 6, -6, 6, 0].map((x) => ({ transform: `translateX(${x}px)` })), {
        duration: 450,
        easing: "ease-in-out",
      });
    }
  };
  const askMissing = () => {
    if (!emailOk) {
      setEmailAsked(true);
      document.getElementById("receipt-email")?.focus();
      shake(emailCardRef.current);
    } else {
      setConsentAsked(true);
      shake(consentCardRef.current);
    }
  };
  const emailMissing = emailAsked && !email;

  // no method to pay with: only a free order goes through, which the quote has to show first
  if (!method.gateway_type && !quote.data && !quote.isError) return <Skeleton round className="h-64" />;
  if (!method.gateway_type && quote.data && Number(quote.data.final_price) > 0) return <NoMethods />;

  return (
    // a form: Enter in the email field pays; noValidate keeps the browser's bubble out, the field says it itself
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canPay) pay();
        else if (ready) askMissing();
      }}
    >
      {me.data && !me.data.email && method.asks_email !== false && (
        <div ref={emailCardRef}>
        <Card round>
          {/* every text on the card's 20px line, as the plan card above it */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <span className="flex shrink-0 items-center gap-2.5 text-xs">
                {method.gateway_type === "TELEGRAM_STARS" ? <Star className="size-[15px]" /> : <CreditCard className="size-[15px]" />}
                {t("purchase.method")}
              </span>
              <span className="min-w-0 text-sm font-semibold">{methodLabel(method, t)}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="receipt-email" className="text-xs text-foreground">
                {t("purchase.email")}
                {/* a red asterisk when this method can't pay without it, as the panel's Field */}
                {method.requires_email && <span className="text-error"> *</span>}
              </label>
              <Input
                id="receipt-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={typedEmail ?? ""}
                onChange={(e) => onEmailChange(e.target.value)}
                aria-invalid={emailInvalid || emailMissing}
                required={method.requires_email}
                className="w-full"
              />
              {emailInvalid && <FormError>{t("purchase.emailInvalid")}</FormError>}
              {emailMissing && <FormError>{t("purchase.emailRequired")}</FormError>}
            </div>
          </div>
        </Card>
        </div>
      )}

      {quote.isError && (
        <div className="flex items-center justify-between gap-3">
          <FormError>{getErrorMessage(quote.error, t("errors.generic"))}</FormError>
          <Button variant="glass" className="shrink-0" onClick={() => void quote.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      )}
      {checkout.isError && (
        <FormError>
          {checkout.error instanceof StarsInvoiceError
            ? t(`payment.stars.${checkout.error.outcome}`)
            : checkout.error instanceof UnsafePaymentUrlError
              ? t("payment.unsafeUrl")
              : getErrorMessage(checkout.error, t("errors.generic"))}
        </FormError>
      )}
      {stopReason && <FormError>{stopReason}</FormError>}
      {showPreview && !terms && <RenewalPreview />}
      {terms && (
        <div ref={consentCardRef}>
        <Card round>
          <div className="flex flex-col gap-3">
            {/* a full-width switch, not a small box: what the purchase does next is the customer's call */}
            <OptionRow selected={consented} onClick={() => setConsent(!consented)}>
              <span className="flex items-center gap-2.5 text-sm">
                {consented ? (
                  <SquareCheck className="size-4 shrink-0 text-primary" />
                ) : (
                  <Square className="size-4 shrink-0" />
                )}
                {t(consented ? "purchase.recurring.enabled" : "purchase.recurring.turnOn")}
              </span>
            </OptionRow>
            <p className="text-xs text-foreground/80">{terms.summary}</p>
            {consentMissing && (
              <p className={`text-xs ${consentAsked ? "text-error" : "text-warning"}`}>{t("purchase.recurring.required")}</p>
            )}
          </div>
        </Card>
        </div>
      )}
      {/* a change replaces the subscription: say what carries over */}
      {type === "CHANGE" && quote.data && (
        <p className="px-3 text-xs text-warning">
          {t(`purchase.typeNotice.${typeNoticeKey(quote.data)}`, { count: quote.data.change_credit_days })}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {awaited !== null ? (
          <AwaitPaymentButton key={awaited} orderId={awaited} onStop={stopWaiting} />
        ) : (
          <PulseButton type="submit" disabled={!ready} dimmed={!emailOk || consentMissing}>
            {quote.data && Number(quote.data.final_price) === 0
              ? t("purchase.getFree")
              : t("purchase.pay", { amount: amount ?? "…" })}
          </PulseButton>
        )}
        <LegalNotice
          kinds={["OFFER"]}
          message="payNotice"
          extra={
            consented && terms
              ? {
                  key: "RECURRING_TERMS",
                  link: t("purchase.recurring.termsLink"),
                  title: t("purchase.recurring.termsTitle"),
                  icon: RefreshCw,
                  body: terms.text,
                }
              : null
          }
        />
      </div>
    </form>
  );
}


// Local UI state only. Never share the real consent state or fabricate a terms ID.
function RenewalPreview() {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(false);
  return (
    <Card round>
      <div className="flex flex-col gap-3">
        <OptionRow selected={checked} onClick={() => setChecked(!checked)}>
          <span className="flex items-center gap-2.5 text-sm">
            {checked ? (
              <SquareCheck className="size-4 shrink-0 text-primary" />
            ) : (
              <Square className="size-4 shrink-0" />
            )}
            {t("purchase.recurring.preview")}
          </span>
        </OptionRow>
        <p className="text-xs text-foreground/80">{t("purchase.recurring.previewNote")}</p>
      </div>
    </Card>
  );
}
