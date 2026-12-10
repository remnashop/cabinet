import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { LegalNotice } from "@entities/legal/LegalNotice";
import { useAutoRenewQuery, useSetAutoRenew, type AutoRenewState } from "@entities/subscription/api";
import { getErrorMessage } from "@shared/api/http";
import { formatDate, formatDateTime } from "@shared/lib/format";
import { Button } from "@shared/ui/Button";
import { Card } from "@shared/ui/Card";
import { FormError } from "@shared/ui/FormError";
import { IconCircle } from "@shared/ui/IconCircle";
import { DialogFooter, Modal } from "@shared/ui/Modal";

function statusKey(state: AutoRenewState) {
  if (state.payment_in_flight) return "inFlight" as const;
  if (state.paused) return "paused" as const;
  if (state.retrying) return "retrying" as const;
  if (state.enabled) return "on" as const;
  return "off" as const;
}

export function AutoRenewCard({ subscriptionId, expiresAt }: { subscriptionId: number; expiresAt: string }) {
  const { t, i18n } = useTranslation();
  const state = useAutoRenewQuery(subscriptionId).data;
  const setAutoRenew = useSetAutoRenew(subscriptionId);
  const [confirming, setConfirming] = useState(false);

  if (!state || !(state.enabled || state.available || state.can_disable)) return null;
  const close = () => setConfirming(false);
  const nextPayment = state.next_payment_at ? formatDateTime(state.next_payment_at, i18n.language) : null;
  // only the reasons a customer can make sense of have a text
  const reasonKey = `subscription.autoRenew.reasons.${state.last_error}`;
  const reason =
    state.last_error && !state.customer_disabled && (state.paused || state.retrying) && i18n.exists(reasonKey)
      ? t(reasonKey as "subscription.autoRenew.reasons.bank_declined")
      : null;

  const retrying = statusKey(state) === "retrying";
  // what failed, when the next try is, and that paying by hand needn't wait for it
  const topUp = state.last_error === "insufficient_funds";
  const retryNote = [
    reason
      ? t(topUp ? "subscription.autoRenew.retry.declined" : "subscription.autoRenew.retry.failed", { reason })
      : t("subscription.autoRenew.retry.failedPlain"),
    nextPayment && t(topUp ? "subscription.autoRenew.retry.topUp" : "subscription.autoRenew.retry.again", { when: nextPayment }),
    t("subscription.autoRenew.retry.manual"),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Card round>
      <div className="flex flex-col gap-3">
        {/* the push offer's head: a circled icon, the status and what it means beside it */}
        <div className="flex min-w-0 items-start gap-3">
          <IconCircle icon={RefreshCw} />
          <div className="flex min-w-0 flex-1 flex-col text-xs text-muted-foreground">
            <span className="text-sm font-medium text-foreground">{t(`subscription.autoRenew.status.${statusKey(state)}`)}</span>
            {retrying && <p>{retryNote}</p>}
            {reason && !retrying && <p>{t("subscription.autoRenew.reason", { reason })}</p>}
            {state.payment_in_flight && <p>{t("subscription.autoRenew.inFlightNote")}</p>}
            {state.enabled && !retrying && nextPayment && <p>{t("subscription.autoRenew.nextPayment", { when: nextPayment })}</p>}
            {!state.enabled && state.terms && <p>{state.terms.summary}</p>}
          </div>
        </div>
        {setAutoRenew.error && <FormError>{getErrorMessage(setAutoRenew.error, t("errors.generic"))}</FormError>}
        {state.can_disable ? (
          <Button variant="glass" onClick={() => setConfirming(true)}>
            {t("subscription.autoRenew.disable")}
          </Button>
        ) : (
          state.available &&
          state.terms && (
            <div className="flex flex-col gap-2">
              {/* the tap is the consent: it accepts exactly the terms shown */}
              <Button
                variant="glassAccent"
                disabled={setAutoRenew.isPending}
                onClick={() => state.terms && setAutoRenew.mutate({ enabled: true, terms_id: state.terms.terms_id })}
              >
                {t("subscription.autoRenew.enable")}
              </Button>
              <LegalNotice
                kinds={[]}
                message="enableNotice"
                extra={{
                  key: "RECURRING_TERMS",
                  link: t("purchase.recurring.termsLink"),
                  title: t("purchase.recurring.termsTitle"),
                  icon: RefreshCw,
                  body: state.terms.text,
                }}
              />
            </div>
          )
        )}
      </div>
      {/* turning it off is a second step: first what the customer gives up, keeping it is the main button */}
      <Modal open={confirming} narrow icon={RefreshCw} onClose={close} title={t("subscription.autoRenew.disableTitle")}>
        <p className="whitespace-pre-line text-sm text-foreground/80">
          {t("subscription.autoRenew.disableText", { date: formatDate(expiresAt, i18n.language) })}
        </p>
        {setAutoRenew.error && (
          <p className="mt-3 text-xs text-error">{getErrorMessage(setAutoRenew.error, t("errors.generic"))}</p>
        )}
        <DialogFooter>
          {/* stacked: both labels are long, and keeping it comes first */}
          <div className="flex w-full flex-col gap-2">
            <Button variant="glassAccent" onClick={close}>
              {t("subscription.autoRenew.keep")}
            </Button>
            <Button
              variant="glass"
              disabled={setAutoRenew.isPending}
              onClick={() => setAutoRenew.mutate({ enabled: false }, { onSuccess: close })}
            >
              {t("subscription.autoRenew.disableAnyway")}
            </Button>
          </div>
        </DialogFooter>
      </Modal>
    </Card>
  );
}
