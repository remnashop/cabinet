// most gateways confirm within seconds; after that, back off
export function nextPollDelay(attempt: number): number {
  return attempt < 10 ? 2000 : 5000;
}

// after this a still-PENDING order is reported as "processing", the backend notifies the user later
export const POLL_TIMEOUT_MS = 180_000;

// a paid order's subscription: usually there in a second or two
export const ISSUE_POLL_MS = 1500;
// after this the wait gets its way out: an order an admin has to settle may wait for hours
export const ISSUE_SLOW_MS = 30_000;
export const ISSUE_SLOW_POLL_MS = 15_000;
