import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getTransaction, type Transaction } from "@entities/transaction/api";
import { ApiError, NetworkError } from "@shared/api/http";

import { ISSUE_POLL_MS, ISSUE_SLOW_MS, ISSUE_SLOW_POLL_MS, nextPollDelay, POLL_TIMEOUT_MS } from "./poll";
import { usePaymentStatus } from "./usePaymentStatus";

vi.mock("@entities/transaction/api", () => ({ getTransaction: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchTx = vi.mocked(getTransaction);
const tx = (status: Transaction["status"], awaiting_fulfillment?: boolean) => ({ id: 7, status, awaiting_fulfillment }) as Transaction;

const onRender = vi.fn<(s: ReturnType<typeof usePaymentStatus>) => void>();
const status = () => onRender.mock.lastCall?.[0].status;
let root: ReturnType<typeof createRoot>;

function Probe() {
  onRender(usePaymentStatus(7));
  return null;
}

async function mount() {
  root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Probe)));
  });
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  fetchTx.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  vi.useRealTimers();
});

describe("nextPollDelay", () => {
  it("polls every 2s for the first 10 attempts, then every 5s", () => {
    expect(nextPollDelay(0)).toBe(2000);
    expect(nextPollDelay(9)).toBe(2000);
    expect(nextPollDelay(10)).toBe(5000);
  });
});

describe("usePaymentStatus", () => {
  it("stops on PAID", async () => {
    fetchTx.mockResolvedValueOnce(tx("PENDING")).mockResolvedValueOnce(tx("PENDING")).mockResolvedValue(tx("PAID"));
    await mount();
    expect(status()).toBe("pending");
    await advance(2000);
    await advance(2000);
    expect(status()).toBe("paid");
    expect(fetchTx).toHaveBeenCalledTimes(3);
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(3);
  });

  it("waits for the subscription after PAID", async () => {
    fetchTx.mockResolvedValueOnce(tx("PAID", true)).mockResolvedValue(tx("PAID", false));
    await mount();
    expect(status()).toBe("issuing");
    await advance(ISSUE_POLL_MS);
    expect(status()).toBe("paid");
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(2);
  });

  it("says a long wait is delayed, past the payment's own deadline too, and ends it once issued", async () => {
    fetchTx.mockResolvedValue(tx("PAID", true));
    await mount();
    await advance(ISSUE_SLOW_MS - ISSUE_POLL_MS);
    expect(status()).toBe("issuing");
    await advance(ISSUE_POLL_MS * 2);
    expect(status()).toBe("delayed");
    await advance(POLL_TIMEOUT_MS);
    expect(status()).toBe("delayed");
    fetchTx.mockResolvedValue(tx("PAID", false));
    await advance(ISSUE_SLOW_POLL_MS);
    expect(status()).toBe("paid");
  });

  it("offers a way out of the wait when the connection is lost after PAID", async () => {
    fetchTx.mockResolvedValueOnce(tx("PAID", true)).mockRejectedValue(new NetworkError("offline"));
    await mount();
    expect(status()).toBe("issuing");
    await advance(ISSUE_SLOW_MS + 5000);
    expect(status()).toBe("delayed");
    fetchTx.mockResolvedValue(tx("PAID", false));
    await advance(ISSUE_SLOW_POLL_MS);
    expect(status()).toBe("paid");
  });

  it.each(["FAILED", "CANCELED", "REFUNDED"] as const)("stops on %s as failed", async (final) => {
    fetchTx.mockResolvedValue(tx(final));
    await mount();
    expect(status()).toBe("failed");
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(1);
  });

  it("stops on a 4xx and exposes the error", async () => {
    const err = new ApiError(404, "Transaction not found", "PAYMENT_ORDER_NOT_FOUND");
    fetchTx.mockRejectedValue(err);
    await mount();
    expect(status()).toBe("error");
    expect(onRender.mock.lastCall?.[0].error).toBe(err);
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(1);
  });

  it("retries a 5xx, a 429 and a network error until PAID", async () => {
    fetchTx
      .mockRejectedValueOnce(new ApiError(500, "boom"))
      .mockRejectedValueOnce(new NetworkError("offline"))
      .mockRejectedValueOnce(new ApiError(429, "Too many requests"))
      .mockResolvedValue(tx("PAID"));
    await mount();
    await advance(2000);
    await advance(2000);
    await advance(2000);
    expect(status()).toBe("paid");
    expect(fetchTx).toHaveBeenCalledTimes(4);
  });

  it("gives up after POLL_TIMEOUT_MS of PENDING", async () => {
    fetchTx.mockResolvedValue(tx("PENDING"));
    await mount();
    await advance(POLL_TIMEOUT_MS);
    expect(status()).toBe("timeout");
    const calls = fetchTx.mock.calls.length;
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(calls);
  });

  it("stops polling on unmount", async () => {
    fetchTx.mockResolvedValue(tx("PENDING"));
    await mount();
    await advance(1000);
    act(() => root.unmount());
    const calls = fetchTx.mock.calls.length;
    await advance(60_000);
    expect(fetchTx).toHaveBeenCalledTimes(calls);
  });
});
