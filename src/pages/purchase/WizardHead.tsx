import { Check, Gift, Zap } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { methodQuoteInput, useQuoteQuery, type PaymentMethod, type Plan, type PlanAccess, type Quote } from "@entities/plan/api";
import { PlanIcon } from "@entities/plan/PlanIcon";
import { durationLabel } from "@features/purchase/wizard";
import { formatPrice } from "@shared/lib/format";
import { PILL_SPRING } from "@shared/lib/motion";
import { Ripple } from "@shared/ui/Ripple";

import { PlanLimits } from "./PlanLimits";
import { receiptAmounts } from "./receipt";

interface HeadProps {
  plan: Plan;
  /** false: a trial whose limits an older backend doesn't send */
  showLimits: boolean;
  step: 0 | 1 | 2;
  days: number | null;
  method: PaymentMethod | null;
  currency: string;
  access: PlanAccess;
  /** the only payment method is taken without asking: its step isn't one */
  skipMethod: boolean;
  onStep: (step: 0 | 1) => void;
}

const STEPS = ["purchase.stepDuration", "purchase.stepMethod", "purchase.stepSummary"] as const;

export function WizardHead(props: HeadProps) {
  const { plan, showLimits, step, days, method, currency, access } = props;
  const { t, i18n } = useTranslation();
  // the picked method's quote, as its row and the summary show it: its markup and the gateway's minimum are in
  const base = days === null ? null : { plan_id: plan.id, duration_days: days, currency, ...access };
  const quote = useQuoteQuery(base && method ? methodQuoteInput(base, method) : base);
  const price = quote.data && { price: quote.data.final_price, currency: quote.data.currency };
  return (
    <div className="mb-5 flex flex-col gap-5">
      <DotStepper {...props} />
      <div className="relative overflow-hidden rounded-card glass-panel p-5 text-foreground lg:p-4">
        <div className="relative flex items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <PlanIcon
                id={plan.icon_emoji_id}
                glyph={plan.icon_emoji_fallback}
                className="size-4 shrink-0"
                fallback={plan.is_trial ? <Gift className="size-4 shrink-0" /> : <Zap className="size-4 shrink-0" />}
              />
              <span className="truncate text-base font-bold">{plan.name}</span>
            </span>
            {showLimits && <PlanLimits plan={plan} />}
          </div>
          {days !== null && step > 0 && (
            <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
              <span className="rounded-full bg-tint/[0.12] px-2.5 py-1 text-xs font-semibold">{durationLabel(days, t)}</span>
              {step === 1 && price && (
                <span className="text-2xl leading-none font-bold tabular-nums tracking-tight">
                  {formatPrice(price.price, price.currency, i18n.language)}
                </span>
              )}
            </div>
          )}
        </div>
        {step === 2 && quote.data && <Receipt quote={quote.data} />}
      </div>
    </div>
  );
}

function Receipt({ quote }: { quote: Quote }) {
  const { t, i18n } = useTranslation();
  const money = (amount: number | string) => formatPrice(amount, quote.currency, i18n.language);
  const { base, credit, payable, promo, discount, minRaise, minOnly, final } = receiptAmounts(quote);
  const lines: [label: string, amount: string, off: boolean][] = [];
  if (minOnly) lines.push([t("purchase.receiptMinAmount"), money(final), false]);
  else {
    lines.push([t("purchase.receiptPrice"), money(base), false]);
    if (credit > 0) lines.push([t("purchase.receiptCredit"), `−${money(credit)}`, false]);
    if (quote.plan_discount_percent > 0) {
      lines.push([t("purchase.receiptPromo", { percent: quote.plan_discount_percent }), `−${money(promo)}`, true]);
    }
    if (quote.discount_percent > 0) {
      lines.push([t("purchase.receiptDiscount", { percent: quote.discount_percent }), `−${money(discount)}`, true]);
    }
    if (minRaise > 0) lines.push([t("purchase.receiptMinAmount"), `+${money(minRaise)}`, false]);
  }
  return (
    <div className="relative mt-4 flex flex-col gap-2.5 border-t border-dashed border-tint/15 pt-4 text-sm">
      <div className="flex flex-col gap-1">
        {lines.map(([label, amount, off]) => (
          <div key={label} className="flex justify-between gap-3">
            <span className="text-muted-foreground">{label}</span>
            <span className={`font-semibold tabular-nums ${off ? "text-success" : ""}`}>{amount}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-dashed border-tint/15 pt-3.5">
        <span className="text-xs font-semibold uppercase tracking-wide">{t("purchase.total")}</span>
        <span className="flex items-baseline gap-2">
          {final < payable && (
            <span className="text-xs text-muted-foreground tabular-nums line-through">{money(payable)}</span>
          )}
          <span className="text-2xl font-bold leading-tight tabular-nums tracking-tight">{money(final)}</span>
        </span>
      </div>
      {final < payable && (
        <span className="-mt-1.5 self-end text-xs text-success">{t("purchase.savings", { amount: money(payable - final) })}</span>
      )}
    </div>
  );
}

/** The steps in one capsule across the whole width, as the bottom nav's but in the duration tiles' fill: the current one in a highlight that glides
 *  between them; a done one adds a tick and leads back to it; the ones ahead have their names muted. When the names
 *  don't fit (a phone, the ticks of the last step), only the current one keeps its name: the others shrink to
 *  "Step 2", with the tick once done. */
function DotStepper({ step, skipMethod, onStep }: HeadProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // the step and step count the names were found cut on: another step (fewer ticks), the method step dropping out once
  // the methods load, or a resize tries them again; the check below, before paint, falls back if one is cut
  const steps = STEPS.map((key, i) => ({ key, i })).filter(({ i }) => !(i === 1 && skipMethod));
  const fitKey = `${step}/${steps.length}`;
  const [compactAt, setCompactAt] = useState<string | null>(null);
  const compact = compactAt === fitKey;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setCompactAt(null));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (compact || !ref.current) return;
    if ([...ref.current.querySelectorAll(".truncate")].some((el) => el.scrollWidth > el.clientWidth)) setCompactAt(fitKey);
  }, [compact, fitKey, t]);
  return (
    // the panel's TabBar: a 48px glass capsule with 36px tabs 6px in
    <div
      ref={ref}
      className="glass-panel flex h-12 w-full gap-1 rounded-full p-1.5"
    >
      {steps.map(({ key, i }, position) => {
        const done = i < step;
        const current = i === step;
        const named = !compact || current;
        return (
          <button
            key={key}
            type="button"
            disabled={!done}
            onClick={() => onStep(i as 0 | 1)}
            className={`relative isolate flex h-9 min-w-0 ${named ? "flex-auto" : "flex-none"} items-center justify-center rounded-full transition-colors ${
              current ? "text-primary" : done ? "text-foreground hover:bg-tint/[0.06]" : "text-muted-foreground"
            }`}
          >
            {current && (
              <motion.span
                layoutId="wizard-step-pill"
                className="absolute inset-0 -z-10 rounded-full bg-accent"
                transition={PILL_SPRING}
              />
            )}
            <span className="flex min-w-0 items-center gap-1 px-2 text-sm font-medium lg:gap-1.5 lg:px-4">
              {done && <Check className="size-3.5 shrink-0" strokeWidth={3} />}
              <span className="truncate">{named ? t(key) : t("purchase.stepNumber", { number: position + 1 })}</span>
            </span>
            <Ripple />
          </button>
        );
      })}
    </div>
  );
}
