import { readStorage, removeStorage, writeStorage } from "@shared/lib/safe-storage";

// secrets.token_urlsafe(32) on the backend: 43 url-safe characters; the schema caps it at 128
const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

/** The one-time token from the bot's "Sign in to the cabinet" button, carried in the URL
 *  fragment (`#token=`) so it never reaches a proxy log or a Referer. */
export function readBotSignInToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && TOKEN.test(token) ? token : null;
}

const LEGAL_KEY = "cabinet_bot_legal";

/** The locale of the legal notice shown where the bot link was asked for. localStorage: the bot's
 *  button opens a new tab of this browser, where sessionStorage starts empty. */
export function rememberBotLegal(legal?: string): void {
  if (legal) writeStorage(LEGAL_KEY, legal);
  else removeStorage(LEGAL_KEY);
}

export function takeBotLegal(): string | undefined {
  const legal = readStorage(LEGAL_KEY) || undefined;
  removeStorage(LEGAL_KEY);
  return legal;
}
