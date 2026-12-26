import { Settings2, ShoppingCart } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";

import { useLegalDocumentsQuery } from "@entities/legal/api";
import { useCatalogQuery, usePaymentMethodsQuery, useQuoteQuery, type PaymentMethod, type Plan } from "@entities/plan/api";
import { useCabinetSettingsQuery } from "@entities/shop/api";
import { useSubscriptionsQuery, useTrialQuery, type Trial } from "@entities/subscription/api";
import { planTermsChanged } from "@entities/subscription/lib";
import { startPayment } from "@features/payment/start-payment";
import { canPayWith, defaultMethod, freeOrderMethod, LIMIT_REACHED, parseDaysParam, parseWizardParams, RENEWAL_ASKED } from "@features/purchase/wizard";
import { ButtonLink } from "@shared/ui/ButtonLink";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { PageEmpty } from "@shared/ui/PageEmpty";
import { Skeleton } from "@shared/ui/Skeleton";
import { StepTransition } from "@shared/ui/StepTransition";
import { useHideNav } from "@widgets/app-shell/nav-items";
import { PageHeader } from "@widgets/page-header/PageHeader";

import { DurationStep } from "./steps/DurationStep";
import { MethodStep } from "./steps/MethodStep";
import { SummaryStep } from "./steps/SummaryStep";
import { PaymentsOffScreen } from "./WarningBanner";
import { WizardHead } from "./WizardHead";

/** A paid trial as a plan: the catalog leaves trials out, its one duration comes priced with the trial. */
function trialPlan(trial: Trial | undefined, planId: number): Plan | undefined {
  if (!trial?.is_available || trial.is_free || trial.plan_id !== planId || !trial.duration_days) return undefined;
  return {
    id: planId,
    name: trial.plan_name ?? "",
    description: null,
    badge: null,
    type: "BOTH",
    traffic_limit_strategy: "NO_RESET",
    // not shown when an older backend leaves them out
    traffic_limit: trial.traffic_limit ?? 0,
    device_limit: trial.device_limit ?? 0,
    icon_emoji_id: trial.icon_emoji_id,
    icon_emoji_fallback: trial.icon_emoji_fallback,
    is_trial: true,
    order_index: 0,
    durations: [{ days: trial.duration_days, order_index: 0, prices: trial.prices }],
  };
}

export function PlanWizardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // came from a plan change opened at the cap: going back keeps its banner
  const limitReached = (useLocation().state as typeof LIMIT_REACHED | null)?.limitReached === true;
  const planId = Number(useParams().planId);
  const [search] = useSearchParams();
  const { type, subId, access } = parseWizardParams(search);
  const catalog = useCatalogQuery(access);
  const trial = useTrialQuery();
  const methods = usePaymentMethodsQuery();
  // for the summary: loaded while the customer picks, the offer link and the renewal terms don't wait for it there
  useLegalDocumentsQuery();
  const subscriptions = useSubscriptionsQuery();
  // unknown while loading: the steps meanwhile, the checkout itself refuses
  const paymentsOff = useCabinetSettingsQuery().data?.payments_enabled === false;
  // ?days= (buying again after a failed payment): the duration is taken, the wizard opens on the method
  const [chosenDays, setDays] = useState<number | null>(() => parseDaysParam(search));
  const [chosenStep, setStep] = useState<0 | 1 | 2>(() => (parseDaysParam(search) === null ? 0 : 1));
  const [chosenMethod, setMethod] = useState<PaymentMethod | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  // the order the last "pay" created: a pay after going back replaces it
  const [lastOrderId, setLastOrderId] = useState<number | null>(null);

  // RENEW comes straight from the home card, and the catalog has nothing to renew into; a plan link's page
  // would send the user straight back here, so it leaves for the catalog
  // changePath's address, spelled out: a call here stops the React Compiler keeping onBack's memoization
  const exitTo =
    type === "RENEW"
      ? "/"
      : type === "CHANGE"
        ? `/purchase?type=CHANGE&sub=${subId}${access.plan_code ? `&code=${access.plan_code}` : ""}`
        : "/purchase";
  const catalogPlan = catalog.data?.items.find((p) => p.id === planId);
  const trialOffer = catalogPlan ? undefined : trialPlan(trial.data, planId);
  const plan = catalogPlan ?? trialOffer;
  const renewed = type === "RENEW" ? subscriptions.data?.items.find((s) => s.id === subId) : undefined;
  // the duration step's own quote (same cache): an order that costs nothing has no method to choose
  const quotedDays = chosenDays ?? trialOffer?.durations[0].days ?? null;
  const anchorQuote = useQuoteQuery(
    quotedDays !== null && catalog.data
      ? { plan_id: planId, duration_days: quotedDays, currency: catalog.data.anchor_currency, ...access }
      : null,
  );
  const isFree = anchorQuote.data !== undefined && Number(anchorQuote.data.final_price) === 0;
  // a duration the plan no longer sells is no choice: back to picking one
  const days = (plan?.durations.some((d) => d.days === chosenDays) ? chosenDays : null) ?? trialOffer?.durations[0].days ?? null;
  const offered = methods.data?.items.filter((m) => canPayWith(m, plan, days));
  // one method is no choice: it's taken, and the wizard skips its step. A free order, or none offered at all (a Mini App
  // where the shop sells nothing in Telegram), goes on without one; the summary refuses a paid order with none
  const onlyMethod =
    catalog.data && (isFree || offered?.length === 0)
      ? freeOrderMethod(catalog.data.anchor_currency)
      : // a saved card is charged at once: always shown before it's picked
        offered?.length === 1 && !offered[0].card
        ? offered[0]
        : null;
  const skipMethod = onlyMethod !== null;
  // a trial has one duration: it's taken, the wizard opens on the method (the summary with the method taken), and back
  // from there leaves for home
  const isTrial = trialOffer !== undefined;
  const firstStep = isTrial ? (skipMethod ? 2 : 1) : 0;
  const prices = plan?.durations.find((d) => d.days === days)?.prices ?? [];
  // removed in another tab or refused: another card must not take its place unseen, back to the choice
  const cardGone =
    !!chosenMethod?.card && !!methods.data && !methods.data.items.some((m) => m.saved_method_id === chosenMethod.saved_method_id);
  // the method step opens on one already picked; a pick the duration has no price in falls back to it
  const pickedMethod =
    chosenMethod && !cardGone && canPayWith(chosenMethod, plan, days) && prices.some((p) => p.currency === chosenMethod.currency)
      ? chosenMethod
      : defaultMethod(offered ?? [], prices);
  // a method picked for a paid duration before going back to a free one doesn't stick
  const method = isFree ? onlyMethod : (onlyMethod ?? pickedMethod);
  const reached = cardGone && chosenStep === 2 ? 1 : chosenStep;
  const step = (days === null ? 0 : Math.max(reached === 1 && skipMethod ? 2 : reached, firstStep)) as 0 | 1 | 2;

  // the duration step leads on by a tap, the nav stays; past it the step's own buttons lead on
  useHideNav(step > 0);

  const onBack = useCallback(() => {
    if (step === firstStep) {
      void navigate(isTrial ? "/" : exitTo, { replace: true, state: limitReached ? { ...RENEWAL_ASKED, ...LIMIT_REACHED } : RENEWAL_ASKED });
    } else setStep(step === 2 && skipMethod ? 0 : ((step - 1) as 0 | 1));
  }, [step, firstStep, isTrial, skipMethod, exitTo, limitReached, navigate]);

  // every step says what's going on (a purchase, a renewal, a change); the plan's name is on the card under it
  const title = plan ? t(`purchase.titles.${type}`) : t("pages.purchase");
  const fullTitle = plan ? t(`purchase.titlesFull.${type}`) : undefined;
  const header = <PageHeader title={title} fullTitle={fullTitle} onBack={onBack} />;

  if (catalog.isError && !catalog.data) {
    return (
      <>
        {header}
        <ErrorCard round error={catalog.error} onRetry={() => void catalog.refetch()} />
      </>
    );
  }
  // a plan the catalog lacks may be the paid trial: wait for that answer too
  if (!catalog.data || (!catalogPlan && trial.isPending)) {
    return (
      <>
        {header}
        <Skeleton round className="h-64" />
      </>
    );
  }
  if (paymentsOff) {
    return (
      <>
        {header}
        <PaymentsOffScreen />
      </>
    );
  }
  if (!plan) {
    return (
      <>
        {header}
        {type === "RENEW" ? (
          // the plan no longer renews (or never could, an imported one): a plan change takes its place
          <PageEmpty warning title={t("purchase.renewUnavailable")} text={t("purchase.renewUnavailableHint")}>
            <ButtonLink to={`/purchase?type=CHANGE&sub=${subId}`} variant="glassSolid" size="lg" className="w-full">
              <Settings2 className="size-5" />
              {t("home.changePlanDesktop")}
            </ButtonLink>
          </PageEmpty>
        ) : (
          <PageEmpty warning title={t("purchase.planNotFoundTitle")} text={t("purchase.planNotFoundHint")}>
            <ButtonLink to={exitTo} variant="glassSolid" size="lg" className="w-full">
              <ShoppingCart className="size-5" />
              {t("purchase.toCatalog")}
            </ButtonLink>
          </PageEmpty>
        )}
      </>
    );
  }

  return (
    <>
      {header}
      <WizardHead
        plan={plan}
        showLimits={!isTrial || trial.data?.traffic_limit != null}
        step={step}
        days={days}
        method={method}
        currency={catalog.data.anchor_currency}
        access={access}
        skipMethod={skipMethod}
        onStep={(s) => setStep(Math.max(s, firstStep) as 0 | 1)}
      />
      {/* a paid renewal moves the subscription to the plan's terms as they are now */}
      {renewed && planTermsChanged(renewed, plan) && (
        <p className="-mt-2 mb-5 px-3 text-xs text-warning">{t("purchase.termsChanged")}</p>
      )}
      <StepTransition stepKey={step}>
        {step === 0 && (
          <DurationStep
            plan={plan}
            currency={catalog.data.anchor_currency}
            type={type}
            access={access}
            onSelect={(d) => {
              setDays(d);
              // which methods this duration can be paid with is known on the next render: a skipped step is passed there
              setStep(1);
            }}
          />
        )}
        {step === 1 && days !== null && (
          <MethodStep
            plan={plan}
            days={days}
            access={access}
            selected={pickedMethod}
            onSelect={setMethod}
            onNext={() => {
              // the row taken by default is a pick from here on
              setMethod(pickedMethod);
              setStep(2);
            }}
            onBack={onBack}
          />
        )}
        {step === 2 && days !== null && method !== null && (
          <SummaryStep
            plan={plan}
            days={days}
            method={method}
            type={type}
            subId={subId}
            access={access}
            typedEmail={email}
            onEmailChange={setEmail}
            replacesOrderId={lastOrderId}
            onCreated={(result) => {
              setLastOrderId(result.order_id);
              return startPayment(result, method.gateway_type, navigate);
            }}
          />
        )}
      </StepTransition>
    </>
  );
}
