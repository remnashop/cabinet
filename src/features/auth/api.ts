import { useQuery } from "@tanstack/react-query";

import { apiGet, apiPost } from "@shared/api/http";
import { setAccessToken, type AccessToken } from "@shared/api/tokens";
import { clearAttribution, readAttribution } from "@shared/lib/attribution";
import { getPlatform } from "@shared/telegram";

export interface AuthMethods {
  telegram_webapp: boolean;
  telegram_deeplink: boolean;
  email: boolean;
  oauth: string[];
  // null: any domain may sign up
  allowed_email_domains: string[] | null;
  // null: no captcha before an email code
  captcha: CaptchaConfig | null;
  // set while the Mini App is on: a browser with no other way in is sent to the bot
  bot_username: string | null;
  // absent on older backends
  email_required?: boolean;
}

export interface CaptchaConfig {
  provider: "TURNSTILE" | "HCAPTCHA";
  site_key: string;
}

export interface Deeplink {
  bot_url: string;
  expires_in: number;
}

/** The bot confirms the sign-in and this tab polls with the token; absent on a 1.2.0 backend. */
export interface SignInDeeplink extends Deeplink {
  token?: string;
}

// session stays null until the Telegram account answers in the bot
export interface BotSignInCheck {
  session: AccessToken | null;
}

const provider = (name: string) => `/auth/oauth/${encodeURIComponent(name)}`;

// legal_locale goes only with a sign-in that showed the notice (the backend records the acceptance)
const withLegal = (legal?: string) => (legal ? { legal_locale: legal } : {});
const withPlatform = (platform: string | null) =>
  platform ? { first_touch: { platform: platform.slice(0, 32) } } : {};

/** Ends every session but this one. */
export const revokeOtherSessions = () =>
  apiPost<null, object>("/auth/sessions/actions/revoke-others", {});

// the first step of every flow that may create a user carries the first-touch ref/ad and landing data;
// the Mini App's codes travel inside the signed initData instead, with only its platform alongside
export const authApi = {
  methods: () => apiGet<AuthMethods>("/auth/methods"),
  telegram: (initData: string, legal?: string) =>
    apiPost<AccessToken, object>("/auth/telegram", {
      init_data: initData,
      ...withLegal(legal),
      ...withPlatform(getPlatform()),
    }),
  sendEmailCode: (email: string, locale: string, captchaToken?: string) =>
    apiPost<null, object>("/auth/email/code", {
      email,
      locale,
      ...(captchaToken && { captcha_token: captchaToken }),
      ...readAttribution(),
    }),
  verifyEmail: (email: string, code: string, legal?: string) =>
    apiPost<AccessToken, object>("/auth/email/verify", {
      email,
      code,
      ...withLegal(legal),
    }),
  oauthAuthorize: (name: string) =>
    apiPost<{ url: string }, object>(`${provider(name)}/authorize`, {
      audience: "cabinet",
      ...readAttribution(),
    }),
  oauthCallback: (name: string, code: string, state: string, legal?: string) =>
    apiPost<AccessToken, object>(`${provider(name)}/callback`, {
      code,
      state,
      ...withLegal(legal),
    }),
  deeplink: () =>
    apiPost<SignInDeeplink, object>("/auth/telegram/deeplink", { ...readAttribution(), confirm_in_bot: true }),
  botCheck: (token: string, legal?: string) =>
    apiPost<BotSignInCheck, object>("/auth/telegram/actions/check", { token, ...withLegal(legal) }),
  botSignin: (token: string, legal?: string) =>
    apiPost<AccessToken, object>("/auth/telegram/signin", {
      token,
      ...withLegal(legal),
    }),
  // the site-review account's login and password, issued from the dashboard
  review: (login: string, password: string, legal?: string) =>
    apiPost<AccessToken, object>("/auth/review", {
      login,
      password,
      ...withLegal(legal),
    }),
  logout: () => apiPost<null, object>("/auth/logout", {}, undefined, true),
};

export const AUTH_METHODS_KEY = ["auth-methods"];

export function useAuthMethodsQuery() {
  return useQuery({ queryKey: AUTH_METHODS_KEY, queryFn: authApi.methods });
}

export function completeLogin(token: AccessToken): void {
  setAccessToken(token);
  clearAttribution();
}
