import { CreditCard, House } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  usePaymentMethodsQuery,
  methodQuoteInput,
  useQuoteQueries,
  type PaymentMethod,
  type Plan,
  type PlanAccess,
  type Quote,
} from "@entities/plan/api";
import { paymentLogo } from "@entities/plan/gateway-logos";
import { canPayWith, methodKey, methodLabel } from "@features/purchase/wizard";
import { formatMoney, formatNumber } from "@shared/lib/format";
import { AlertMark } from "@shared/ui/AlertMark";
import { Button } from "@shared/ui/Button";
import { ButtonLink } from "@shared/ui/ButtonLink";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { OptionRow } from "@shared/ui/OptionRow";
import { PulseButton } from "@shared/ui/PulseButton";
import { Skeleton } from "@shared/ui/Skeleton";
import { SupportButton } from "@widgets/support/SupportButton";
import { useSupport } from "@widgets/support/use-support";

export function NoMethods() {
  const { t } = useTranslation();
  const supportAvailable = useSupport().available;
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <AlertMark tone="warning" />
      <div className="flex max-w-sm flex-col gap-1.5">
        <h2 className="text-xl font-bold tracking-tight">{t("purchase.noMethods")}</h2>
        <p className="text-sm text-muted-foreground">{t("purchase.noMethodsHint")}</p>
      </div>
      <div className="mt-1 flex w-full max-w-sm flex-col gap-2">
        <SupportButton main />
        {/* the only button when the shop gave no support contact */}
        <ButtonLink to="/" variant={supportAvailable ? "glass" : "glassSolid"} size="lg" className="w-full">
          <House className="size-5" />
          {t("common.home")}
        </ButtonLink>
      </div>
    </div>
  );
}

/** The method fixes the currency; one the chosen duration has no price in can't be picked. Each shows the quote's
 *  total, the user's discount in, the catalog price struck through by it; the catalog price until the quote is in.
 *  A tap picks a row, the button under them goes on with it: a row that moved on by itself looked already picked. */
export function MethodStep({
  plan,
  days,
  access,
  selected,
  onSelect,
  onNext,
  onBack,
}: {
  plan: Plan;
  days: number;
  access: PlanAccess;
  selected: PaymentMethod | null;
  onSelect: (method: PaymentMethod) => void;
  onNext: () => void;
  /** the header's back: the duration step, or out when there's none */
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const methods = usePaymentMethodsQuery();
  const prices = plan.durations.find((d) => d.days === days)?.prices ?? [];
  // one quote per row: a payment method's markup prices each on its own
  const offered = (methods.data?.items ?? []).filter((m) => canPayWith(m, plan, days));
  const priced = offered.filter((m) => prices.some((p) => p.currency === m.currency));
  const quotes = useQuoteQueries(
    priced.map((m) => methodQuoteInput({ plan_id: plan.id, duration_days: days, currency: m.currency, ...access }, m)),
  );
  const quoteFor = (m: PaymentMethod) => quotes[priced.indexOf(m)]?.data;

  if (methods.isError && !methods.data) {
    // PAYMENTS_DISABLED and friends deserve their own text, not "failed to load"
    return (
      <ErrorCard round block error={methods.error} onRetry={() => void methods.refetch()} />
    );
  }
  if (!methods.data) return <Skeleton round className="h-[104px]" />;
  if (offered.length === 0) {
    return <NoMethods />;
  }
  return (
    // the phone's room for the two buttons fixed over the page's bottom, 16px clear of the last row
    <div className="flex flex-col gap-2 pb-[152px] lg:pb-0">
      <h2 className="mb-1 px-5 lg:px-4 text-xs font-semibold uppercase tracking-wide text-foreground">
        {t("purchase.chooseMethod")}
      </h2>
      {offered.map((m) => {
        const price = prices.find((p) => p.currency === m.currency);
        const logo = m.card?.kind === "BANK_CARD" ? undefined : paymentLogo(m.gateway_type, m.card?.kind ?? m.method);
        const markup = Number(quoteFor(m)?.method_markup_percent ?? 0);
        return (
          <OptionRow
            key={methodKey(m)}
            disabled={!price}
            selected={selected !== null && methodKey(m) === methodKey(selected)}
            onClick={() => onSelect(m)}
            aside={price ? <MethodPrice price={price} quote={quoteFor(m)} /> : t("purchase.noPrice")}
          >
            <span className="flex min-w-0 items-center gap-3">
              {logo ? (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-tint/[0.06]">
                  <img src={logo} alt="" draggable={false} className="size-[22px] object-contain" />
                </span>
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
                  <CreditCard className="size-4" />
                </span>
              )}
              {/* the mark wraps under the name only when the row is too narrow for both */}
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-semibold">{methodLabel(m, t)}</span>
                {m.is_recommended && (
                  <span
                    data-recommended
                    className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary-foreground"
                  >
                    {t("purchase.recommendedMethod")}
                  </span>
                )}
                {markup > 0 && (
                  <span
                    data-method-markup
                    className="shrink-0 rounded-full bg-tint/[0.08] px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
                  >
                    {t("purchase.methodMarkup", { percent: formatNumber(markup, i18n.language) })}
                  </span>
                )}
              </span>
            </span>
          </OptionRow>
        );
      })}
      {/* a phone: over the page's bottom, as the nav they replace; a desktop: under the rows */}
      <div className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-[560px] flex-col gap-2 px-4 pb-[max(var(--safe-bottom),16px)] lg:static lg:mx-0 lg:mt-3 lg:max-w-none lg:flex-row lg:p-0">
        {/* the nav's fill, so the rows scrolling under it don't show through */}
        <div className="rounded-full shadow-2xl max-lg:glass-bar lg:flex-1 lg:bg-surface/50 lg:shadow-none">
          <Button data-back variant="glass" size="lg" onClick={onBack} className="w-full">
            {t("common.back")}
          </Button>
        </div>
        <PulseButton disabled={!selected} onClick={onNext} className="lg:flex-1">
          {t("common.continue")}
        </PulseButton>
      </div>
    </div>
  );
}

function MethodPrice({ price, quote }: { price: { currency: string; price: string }; quote: Quote | undefined }) {
  const { t, i18n } = useTranslation();
  const money = (amount: string) => formatMoney(amount, price.currency, i18n.language);
  const amount =
    !quote || Number(quote.final_price) >= Number(price.price) ? (
      money(quote?.final_price ?? price.price)
    ) : (
      <span className="flex items-baseline gap-1.5">
        <span className="text-xs font-normal text-muted-foreground line-through">{money(price.price)}</span>
        {money(quote.final_price)}
      </span>
    );
  // the gateway takes no less: the total is its minimum, not the plan's price
  if (!(Number(quote?.min_amount_raise ?? 0) > 0)) return amount;
  return (
    <span className="flex flex-col items-end gap-0.5">
      {amount}
      <span data-min-amount className="text-[11px] font-medium text-muted-foreground">
        {t("purchase.minAmount")}
      </span>
    </span>
  );
}
