import { Gift, House, RefreshCw, Settings2, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, matchPath, useLocation, useNavigate, useSearchParams } from "react-router";

import { useCatalogQuery, useRenewalCatalogQueries, type Plan } from "@entities/plan/api";
import { PlanIcon } from "@entities/plan/PlanIcon";
import { PlanDescription } from "@entities/plan/PlanDescription";
import { useCabinetSettingsQuery } from "@entities/shop/api";
import { useSubscriptionsQuery, type OwnSubscription } from "@entities/subscription/api";
import { canBuyMore, canRenew, isRunningPaid } from "@entities/subscription/lib";
import { bestMonthlyRate, effectivePrice, minPrice } from "@features/purchase/savings";
import { changePath, durationLabel, LIMIT_REACHED, parseWizardParams, type RENEWAL_ASKED } from "@features/purchase/wizard";
import { formatPrice } from "@shared/lib/format";
import { buttonClass } from "@shared/ui/button-class";
import { ButtonLink } from "@shared/ui/ButtonLink";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { PageEmpty } from "@shared/ui/PageEmpty";
import { Ripple } from "@shared/ui/Ripple";
import { Skeleton } from "@shared/ui/Skeleton";
import { PageHeader } from "@widgets/page-header/PageHeader";
import { SupportButton } from "@widgets/support/SupportButton";
import { SubscriptionCard } from "@widgets/subscription-cards/SubscriptionCard";
import { useSupport } from "@widgets/support/use-support";

import { PlanLimits } from "./PlanLimits";
import { PaymentsOffBanner, WarningBanner } from "./WarningBanner";

// the card's grid with its button, and without it (an inert card): no empty track, so no gap where the button would be
const WITH_BUTTON =
  "grid-rows-[auto_auto_1fr_auto] [grid-template-areas:'head_head'_'desc_desc'_'feat_price'_'btn_btn'] lg:grid-cols-[1fr_auto_9rem] lg:[grid-template-areas:'head_price_btn'_'desc_price_btn'_'feat_price_btn']";
const NO_BUTTON =
  "grid-rows-[auto_auto_1fr] [grid-template-areas:'head_head'_'desc_desc'_'feat_price'] lg:[grid-template-areas:'head_price'_'desc_price'_'feat_price']";

/** The price before the plan's promotion, struck out, and the promotion's percent. */
function OldPrice({ price, percent, dimmed }: { price: string; percent: number | undefined; dimmed: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-xs">
      <span className="text-muted-foreground line-through">{price}</span>
      <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${dimmed ? "bg-white/10" : "bg-white/20"}`}>
        −{percent}%
      </span>
    </span>
  );
}

function PlanCard(props: { plan: Plan; currency: string; to?: string; state?: object; current?: boolean }) {
  const { plan, currency, to, state, current } = props;
  const { t, i18n } = useTranslation();
  const price = minPrice(plan, currency);
  // no room for one more: the card and its badge muted
  const dimmed = !to && !current;
  const money = (amount: string) => formatPrice(amount, currency, i18n.language);
  // one period in this currency: its exact price and the period, not "from"
  const priced = plan.durations.filter((d) => d.prices.some((p) => p.currency === currency));
  const single = priced.length === 1 ? priced[0] : null;
  // several periods: the lowest rate per month, the way long periods compare; a free period keeps "Free"
  const rate = !single && price !== null && Number(effectivePrice(price)) > 0 ? bestMonthlyRate(plan, currency) : null;
  const body = (
    <>
      {plan.badge && !dimmed && (
        <span
          className="pointer-events-none absolute inset-y-0 -left-1/2 hidden w-1/2 bg-linear-to-r from-transparent via-white/[0.06] to-transparent motion-safe:block motion-safe:animate-shine"
        />
      )}
      {/* phone: the name, the description, what's inside with the price beside it, the button under them; desktop: one
          row, the text on the left, the price and a compact button on the right. What's inside sits at the bottom
          on both, so a card without a description keeps its taller neighbours' edges */}
      <div className={`relative grid h-full grid-cols-[1fr_auto] gap-3 lg:grid-rows-[auto_auto_1fr] lg:gap-x-6 lg:gap-y-2 ${to ? WITH_BUTTON : NO_BUTTON}`}>
        <div className="flex items-center justify-between gap-2 [grid-area:head] lg:justify-start">
          <span className="flex min-w-0 items-center gap-1.5">
            <PlanIcon
              id={plan.icon_emoji_id}
              glyph={plan.icon_emoji_fallback}
              className="size-4 shrink-0"
              fallback={plan.is_trial ? <Gift className="size-4 shrink-0" /> : <Zap className="size-4 shrink-0" />}
            />
            <span className="truncate text-base font-bold">{plan.name}</span>
          </span>
          {current ? (
            <span className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
              {t("purchase.currentPlan")}
            </span>
          ) : (
            plan.badge && (
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                  dimmed ? "bg-white/10" : "bg-primary text-primary-foreground"
                }`}
              >
                {t(`purchase.badge.${plan.badge}`)}
              </span>
            )
          )}
        </div>
        {plan.description && (
          <p className="text-xs text-muted-foreground [grid-area:desc]">
            <PlanDescription markup={plan.description_markup ?? plan.description} />
          </p>
        )}
        <PlanLimits plan={plan} className="self-end [grid-area:feat] lg:flex-row lg:gap-4" />
        {rate !== null ? (
          <span className="flex flex-col items-end gap-1 self-end [grid-area:price] lg:self-center">
            {rate.original !== null && (
              <OldPrice price={money(String(rate.original))} percent={plan.discount_percent} dimmed={dimmed} />
            )}
            <span className="text-2xl leading-none font-bold tabular-nums tracking-tight">
              {t("purchase.fromPerMonth", { price: money(String(rate.amount)) })}
            </span>
            <span className="text-xs text-muted-foreground">{t("purchase.billedFor", { period: durationLabel(rate.days, t) })}</span>
          </span>
        ) : price !== null && (
          <span className="flex flex-col items-end gap-1 self-end [grid-area:price] lg:self-center">
            {price.discounted_price && (
              <OldPrice price={money(price.price)} percent={plan.discount_percent} dimmed={dimmed} />
            )}
            <span className="text-2xl leading-none font-bold tabular-nums tracking-tight">
              {/* "from Free" reads wrong: a free period is the cheapest, it says enough */}
              {single || Number(effectivePrice(price)) === 0
                ? money(effectivePrice(price))
                : t("purchase.from", { price: money(effectivePrice(price)) })}
            </span>
            {single && (
              <span className="text-xs text-muted-foreground">
                {single.days === 0 ? durationLabel(0, t) : t("purchase.per", { period: durationLabel(single.days, t) })}
              </span>
            )}
          </span>
        )}
        {to && <span className={`${buttonClass("glass", "md")} [grid-area:btn] lg:self-center`}>{t("purchase.choose")}</span>}
      </div>
    </>
  );
  const frame = "relative block overflow-hidden rounded-card glass-panel p-5 lg:p-4";
  if (!to) {
    return (
      <div className={`${frame} ${dimmed ? "text-muted-foreground" : "text-foreground"}`}>
        {body}
      </div>
    );
  }
  return (
    <Link to={to} state={state} className={`${frame} text-foreground`}>
      {body}
      <Ripple />
    </Link>
  );
}

const renewPath = (sub: OwnSubscription) => `/purchase/${sub.plan_id}?type=RENEW&sub=${sub.id}`;

export function PurchasePage() {
  const { t } = useTranslation();
  const [search] = useSearchParams();
  const { type, subId, access } = parseWizardParams(search);
  const code = access.plan_code;
  const catalog = useCatalogQuery(access);
  const settings = useCabinetSettingsQuery();
  const subscriptions = useSubscriptionsQuery();
  const owned = subscriptions.data?.items ?? [];
  const atCap = settings.data !== undefined && !canBuyMore(settings.data.max_active_subscriptions, owned);
  const running = type === "NEW" ? owned.filter(isRunningPaid) : [];
  // each one's own renewal catalog, as on the home page: the open one misses a plan off sale or reached by a link.
  // At the cap a purchase lists every paid one to renew; below it, only a running one is worth asking about; a change
  // renews only its own
  const renewChecked =
    type !== "NEW" ? owned.filter((s) => s.id === subId) : atCap ? owned.filter((s) => !s.is_trial) : running;
  const renewals = useRenewalCatalogQueries(renewChecked.map((s) => s.id));
  const renewable = (sub: OwnSubscription) => canRenew(sub, renewals[renewChecked.indexOf(sub)]?.data?.items ?? []);
  const navigate = useNavigate();
  const location = useLocation();
  const [buyAnother, setBuyAnother] = useState(
    () => (location.state as typeof RENEWAL_ASKED | null)?.renewalAsked === true,
  );
  // a second subscription is more often a missed renewal than a wish; only what a renewal would accept counts,
  // a plan closed to renewal has nothing to offer instead. Asked only while one more can be bought at all
  const askRenewal =
    !buyAnother &&
    settings.data !== undefined &&
    settings.data.payments_enabled &&
    !atCap &&
    running.some(renewable);
  // the only one: the sheet renews it in one tap
  const renewableRunning = running.filter(renewable);
  const renewOnly = renewableRunning.length === 1 ? renewableRunning[0] : undefined;
  const supportAvailable = useSupport().available;

  const title = type === "CHANGE" ? t("purchase.changeTitle") : t("purchase.catalog");
  // a plan change hides the current plan, so it needs the subscriptions before listing anything
  const change = type === "CHANGE";
  let body: ReactNode;
  if (catalog.isError && !catalog.data) body = <ErrorCard round error={catalog.error} onRetry={() => void catalog.refetch()} />;
  else if (change && subscriptions.isError && !subscriptions.data) body = <ErrorCard round error={subscriptions.error} onRetry={() => void subscriptions.refetch()} />;
  // a plan link's change may turn into a renewal: its renewal catalog decides, before anything shows
  else if (!catalog.data || (change && (!subscriptions.data || (code && renewals.some((r) => r.isPending))))) {
    body = [0, 1, 2].map((i) => <Skeleton round key={i} className="h-[212px]" />);
  } else {
    // unknown until both load: don't flash the banner or block the cards meanwhile
    const blocked = type === "NEW" && subscriptions.data !== undefined && atCap;
    // unknown while loading: the cards stay open, the checkout itself refuses
    const paymentsOff = settings.data?.payments_enabled === false;
    // a plan change lists the one the subscription is already on too, first, marked and not to pick
    const changing = change ? subscriptions.data?.items.find((s) => s.id === subId) : undefined;
    const currentPlanId = changing?.plan_id;
    const plans = [...catalog.data.items].sort((a, b) => Number(b.id === currentPlanId) - Number(a.id === currentPlanId));
    const query = type !== "NEW" ? `?type=${type}&sub=${subId}${code ? `&code=${code}` : ""}` : code ? `?code=${code}` : "";
    // a plan link opens its plan's wizard straight away, once it's known there's room for one more; at the cap it
    // becomes a plan change, which shows the plan with the banner first
    const linked = code && !change && catalog.data.items.length === 1 ? catalog.data.items[0] : null;
    // the app shell keeps this page while it fades out, reading the next page's URL: no redirects from there
    const here = matchPath("/purchase", location.pathname) !== null;
    if (here && linked && settings.data && subscriptions.data && !blocked && !paymentsOff) {
      return <Navigate to={`/purchase/${linked.id}${query}`} replace />;
    }
    const paid = subscriptions.data?.items.filter((s) => !s.is_trial) ?? [];
    // at the cap with one subscription, buying can only mean changing its plan (or renewing it): straight there
    if (here && blocked && paid.length === 1) {
      return <Navigate to={changePath(paid[0].id, code)} replace state={LIMIT_REACHED} />;
    }
    // the link's plan is the one the subscription is on: following it means renewing, where it renews at all
    if (here && code && changing && plans.length === 1 && plans[0].id === currentPlanId && renewable(changing)) {
      return <Navigate to={renewPath(changing)} replace />;
    }
    const limitReached = (location.state as typeof LIMIT_REACHED | null)?.limitReached === true;
    if (blocked) {
      body = (
        <>
          {paymentsOff ? <PaymentsOffBanner /> : <WarningBanner title={t("purchase.limitTitle")} hint={t("purchase.limitPickHint")} />}
          {paid.map((sub) => (
            <SubscriptionCard key={sub.id} sub={sub} compact>
              <div className="grid grid-cols-2 gap-3">
                {renewable(sub) && (
                  <ButtonLink to={renewPath(sub)} variant="glass" size="md" className="w-full">
                    <RefreshCw className="size-4" />
                    {t("home.renew")}
                  </ButtonLink>
                )}
                <ButtonLink to={changePath(sub.id, code)} variant="glassSolid" size="md" className="col-end-3 w-full">
                  <Settings2 className="size-4" />
                  {t("home.changePlan")}
                </ButtonLink>
              </div>
            </SubscriptionCard>
          ))}
        </>
      );
    } else if (plans.every((p) => p.id === currentPlanId)) {
      body = (
        <PageEmpty
          warning
          title={t(change ? "purchase.emptyChange" : "purchase.empty")}
          text={t(change ? "purchase.emptyChangeHint" : "purchase.emptyHint")}
        >
          <SupportButton main />
          {/* the only button when the shop gave no support contact */}
          <ButtonLink to="/" variant={supportAvailable ? "glass" : "glassSolid"} size="lg" className="w-full">
            <House className="size-5" />
            {t("common.home")}
          </ButtonLink>
        </PageEmpty>
      );
    } else body = (
      <>
        {paymentsOff ? (
          <PaymentsOffBanner />
        ) : (
          limitReached &&
          changing && (
            // the current plan can't be picked here, so renewing it gets its own way out
            <WarningBanner title={t("purchase.limitTitle")} hint={t("purchase.limitChangeHint")}>
              {renewable(changing) && (
                <ButtonLink to={renewPath(changing)} variant="glass" size="md" className="mt-2 self-start">
                  <RefreshCw className="size-4" />
                  {t("purchase.limitRenewInstead")}
                </ButtonLink>
              )}
            </WarningBanner>
          )
        )}
        <div className="grid auto-rows-fr gap-5">
          {plans.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              currency={catalog.data.anchor_currency}
              current={plan.id === currentPlanId}
              to={paymentsOff || plan.id === currentPlanId ? undefined : `/purchase/${plan.id}${query}`}
              state={limitReached ? LIMIT_REACHED : undefined}
            />
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      {/* the catalog is the sidebar's "Buy"; a renewal or a plan change came from the home page and keeps its arrow */}
      <PageHeader title={title} backTo="/" navItem={type === "NEW"} />
      <div className="flex flex-col gap-5">{body}</div>
      {renewOnly ? (
        <ConfirmDialog
          open={askRenewal}
          title={t("purchase.renewInsteadTitle")}
          text={t("purchase.renewInsteadOne", { plan: renewOnly.plan_name })}
          confirmLabel={t("home.renew")}
          onConfirm={() => void navigate(renewPath(renewOnly))}
          cancelLabel={t("purchase.renewInsteadConfirm")}
          onCancel={() => setBuyAnother(true)}
          onClose={() => void navigate("/")}
        />
      ) : (
        <ConfirmDialog
          open={askRenewal}
          title={t("purchase.renewInsteadTitle")}
          text={t("purchase.renewInsteadHint")}
          confirmLabel={t("purchase.renewInsteadConfirm")}
          onConfirm={() => setBuyAnother(true)}
          // the home page holds the renew buttons
          onClose={() => void navigate("/")}
        />
      )}
    </>
  );
}
