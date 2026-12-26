import type { Transaction } from "@entities/transaction/api";
import type { BadgeTone } from "@shared/ui/Badge";

export type PaymentState = Transaction["status"] | "AWAITING";

/** What the customer sees: a paid order whose subscription isn't issued yet is a state of its own. */
export const paymentState = (tx: Transaction): PaymentState => (tx.awaiting_fulfillment ? "AWAITING" : tx.status);

/** The panel's PAYMENT_STATUS_BADGE_TONE: a refund is the accent, not a muted cancel. */
export const STATUS_TONE: Record<PaymentState, BadgeTone> = {
  PAID: "success",
  AWAITING: "warning",
  PENDING: "warning",
  FAILED: "error",
  CANCELED: "neutral",
  REFUNDED: "accent",
};

/** The list shows the status as its currency circle's colour; the badge is for the details. */
export const STATUS_ICON_TONE: Record<PaymentState, string> = {
  PAID: "bg-success/15 text-success",
  AWAITING: "bg-warning/15 text-warning",
  PENDING: "bg-warning/15 text-warning",
  FAILED: "bg-error/15 text-error",
  CANCELED: "bg-tint/[0.06] text-muted-foreground",
  REFUNDED: "bg-accent text-primary",
};
