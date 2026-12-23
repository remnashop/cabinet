import { ChevronRight, CreditCard } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useRemoveSavedMethod, useSavedMethodsQuery, type OwnSavedMethod } from "@entities/saved-method/api";
import { useSubscriptionsQuery } from "@entities/subscription/api";
import { savedCardLabel } from "@features/purchase/wizard";
import { getErrorMessage } from "@shared/api/http";
import { Card } from "@shared/ui/Card";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { EventList, EventRow } from "@shared/ui/EventList";
import { IconCircle } from "@shared/ui/IconCircle";

/** The cards kept in the account; a tap offers to remove one. No cards, no block. */
export function SavedCards() {
  const { t } = useTranslation();
  const cards = useSavedMethodsQuery();
  const subscriptions = useSubscriptionsQuery();
  // kept after closing: the dialog's text stays while it slides out
  const [picked, setPicked] = useState<OwnSavedMethod | null>(null);
  const [open, setOpen] = useState(false);
  const remove = useRemoveSavedMethod(() => setOpen(false));

  const renewed = (card: OwnSavedMethod) =>
    card.auto_renew_subscription_ids
      .map((id) => subscriptions.data?.items.find((s) => s.id === id)?.plan_name ?? `#${id}`)
      .join(", ");
  // one line however many subscriptions renew from it, so every row keeps its height; the removal dialog names them all
  const caption = (card: OwnSavedMethod) => {
    const names = renewed(card);
    return names ? <span className="block truncate">{t("savedCards.autoRenew", { names })}</span> : null;
  };
  const pickedNames = picked ? renewed(picked) : "";
  // no heading above the rows: the word says what they are; on a phone narrower than 360px it wraps, so "Card" there
  const title = (card: OwnSavedMethod) =>
    card.kind === "BANK_CARD" && card.last4 ? (
      <>
        <span className="hidden min-[360px]:inline">{t("savedCards.savedCard", { last4: card.last4 })}</span>
        <span className="min-[360px]:hidden">{savedCardLabel(card, t)}</span>
      </>
    ) : (
      savedCardLabel(card, t)
    );

  return (
    <>
      {!!cards.data?.length && (
        <Card round variant="list">
          <EventList>
            {cards.data.map((card) => (
              <EventRow
                key={card.id}
                icon={<IconCircle icon={CreditCard} />}
                title={title(card)}
                caption={caption(card)}
                aside={<ChevronRight className="size-4 text-muted-foreground" />}
                onClick={() => {
                  remove.reset();
                  setPicked(card);
                  setOpen(true);
                }}
              />
            ))}
          </EventList>
        </Card>
      )}
      <ConfirmDialog
        open={open}
        title={picked?.last4 ? t("savedCards.removeCardTitle", { last4: picked.last4 }) : t("savedCards.removeTitle")}
        text={
          picked
            ? // the title names a card by its digits; anything else is named here
              `${picked.last4 ? "" : `${savedCardLabel(picked, t)}\n\n`}${pickedNames ? t("savedCards.removeRenewals", { names: pickedNames }) : t("savedCards.removeText")}`
            : ""
        }
        confirmLabel={t("savedCards.remove")}
        danger
        pending={remove.isPending}
        error={remove.isError ? getErrorMessage(remove.error, t("errors.generic")) : null}
        onConfirm={() => picked && remove.mutate(picked.id)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
