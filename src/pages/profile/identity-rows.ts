import type { Identity } from "@entities/identity/api";
import type { Me } from "@entities/session/api";
import type { AuthMethods } from "@features/auth/api";

/** A linked method always stays visible (it can be unlinked even if sign-in was switched off since);
 *  an unlinked one only while it can be used to connect. */
export function visibleIdentities(items: Identity[], methods: AuthMethods): Identity[] {
  const enabled: Record<Identity["kind"], boolean> = {
    TELEGRAM: methods.telegram_webapp || methods.telegram_deeplink || methods.oauth.includes("telegram"),
    EMAIL: methods.email,
    GOOGLE: methods.oauth.includes("google"),
    YANDEX: methods.oauth.includes("yandex"),
  };
  return items.filter((i) => i.linked || enabled[i.kind]);
}

export type PasswordRow = "set" | "change" | "needsEmail" | null;

/** The password's row: none while the method is off, and none for staff, whose password is the dashboard's (the
 *  backend refuses them here). Without an email there is no address to sign in with yet. */
export function passwordRow(me: Me, methods: AuthMethods): PasswordRow {
  if (!methods.password || me.role !== "USER") return null;
  if (!me.email) return "needsEmail";
  return me.has_password ? "change" : "set";
}

export type RowAction =
  | "unlink"
  | "connect"
  | "unlinkInBrowser"
  | "connectInBrowser"
  | "onlyMethod"
  | "inDashboard"
  | null;

/** What a row offers; the only linked method none. Inside the Mini App: Telegram stays (initData re-auth every ~15 min would register
 *  a fresh empty account without it), and Google/Yandex block OAuth in embedded WebViews. */
export function rowAction(identity: Identity, miniApp: boolean, onlyLinked = false): RowAction {
  if (!identity.editable) return "inDashboard";
  // the backend refuses the last method (LAST_SIGN_IN_METHOD): don't offer it, say why
  if (identity.linked && onlyLinked) return "onlyMethod";
  if (!miniApp) return identity.linked ? "unlink" : "connect";
  if (identity.kind === "TELEGRAM") return identity.linked ? "unlinkInBrowser" : null;
  if (identity.linked) return "unlink";
  return identity.kind === "EMAIL" ? "connect" : "connectInBrowser";
}
