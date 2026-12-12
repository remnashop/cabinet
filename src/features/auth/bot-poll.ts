import { ApiError } from "@shared/api/http";

export const BOT_POLL_MS = 2500;
const POLL_RETRIES = 3;

/** A dropped connection (common right after switching back from Telegram on a phone) is retried;
 *  the API's own refusal (expired, declined) is final. */
export const retryBotPoll = (failures: number, error: Error) =>
  failures < POLL_RETRIES && !(error instanceof ApiError && error.status < 500 && error.status !== 429);
