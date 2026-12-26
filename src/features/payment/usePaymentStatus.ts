import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { getTransaction, type Transaction } from "@entities/transaction/api";
import { ApiError } from "@shared/api/http";

import { ISSUE_POLL_MS, ISSUE_SLOW_MS, ISSUE_SLOW_POLL_MS, nextPollDelay, POLL_TIMEOUT_MS } from "./poll";
import { markPushPromptEligible } from "@features/push-prompt/push-prompt";

/** issuing: paid, the subscription not there yet; delayed: the same for longer than usual, still polled. */
export type PaymentStatus = "loading" | "pending" | "issuing" | "delayed" | "paid" | "failed" | "timeout" | "error";

interface PaymentState {
  status: PaymentStatus;
  transaction?: Transaction;
  error?: unknown;
}

export function usePaymentStatus(orderId: number | null): PaymentState & { retry: () => void } {
  const client = useQueryClient();
  const [state, setState] = useState<PaymentState>({ status: "loading" });
  // bumped by "Check again" after the timeout: restarts the polling with a fresh deadline
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (orderId === null) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let paidAt: number | null = null;
    const stop = () => {
      ctrl.abort();
      clearTimeout(timer);
      clearTimeout(deadline);
    };
    const deadline = setTimeout(() => {
      stop();
      setState((s) => ({ ...s, status: "timeout" }));
    }, POLL_TIMEOUT_MS);

    const waitForIssue = (since: number, transaction?: Transaction) => {
      const slow = Date.now() - since >= ISSUE_SLOW_MS;
      setState((s) => ({ status: slow ? "delayed" : "issuing", transaction: transaction ?? s.transaction }));
      timer = setTimeout(() => void poll(0), slow ? ISSUE_SLOW_POLL_MS : ISSUE_POLL_MS);
    };

    const poll = async (attempt: number) => {
      try {
        const transaction = await getTransaction(orderId, ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (transaction.status === "PAID") {
          if (paidAt === null) {
            paidAt = Date.now();
            clearTimeout(deadline);
            // something was bought: the home page may offer push now
            markPushPromptEligible();
          }
          if (transaction.awaiting_fulfillment) {
            waitForIssue(paidAt, transaction);
            return;
          }
          stop();
          setState({ status: "paid", transaction });
          // a purchase moves the trial, renewal prices, payments and referral rewards too
          void client.invalidateQueries();
          return;
        }
        if (transaction.status !== "PENDING") {
          stop();
          setState({ status: "failed", transaction });
          return;
        }
        setState({ status: "pending", transaction });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        // 4xx (unknown order, not ours) won't change; network blips, 429 and 5xx are retried until the deadline
        if (err instanceof ApiError && err.status < 500 && err.status !== 429) {
          stop();
          setState({ status: "error", error: err });
          return;
        }
      }
      // the connection lost after the payment: the wait still gets its way out
      if (paidAt !== null) waitForIssue(paidAt);
      else timer = setTimeout(() => void poll(attempt + 1), nextPollDelay(attempt));
    };
    void poll(0);
    return stop;
  }, [orderId, client, run]);

  const retry = () => {
    setState({ status: "loading" });
    setRun((n) => n + 1);
  };
  return { ...state, retry };
}
