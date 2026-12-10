import { CircleUser, House, ShoppingCart, UserPlus } from "lucide-react";
import { createContext, useContext, useLayoutEffect } from "react";

import { useReferralQuery } from "@entities/referral/api";

export const NAV_ITEMS = [
  { key: "subscription", to: "/", end: true, icon: House },
  { key: "purchase", to: "/purchase", end: false, icon: ShoppingCart },
  { key: "referral", to: "/invite", end: false, icon: UserPlus },
  { key: "profile", to: "/profile", end: false, icon: CircleUser },
] as const;

/** AppShell's switch for the bottom nav and the room kept for it. */
export const NavHiddenContext = createContext<(hidden: boolean) => void>(() => undefined);

/** A page's own buttons lead on (a purchase past its first step): no nav, nor room kept for it; back on leaving.
 *  Before paint, so the nav doesn't flash on the step's first frame. */
export function useHideNav(hidden: boolean) {
  const setHidden = useContext(NavHiddenContext);
  useLayoutEffect(() => {
    setHidden(hidden);
    return () => setHidden(false);
  }, [setHidden, hidden]);
}

/** The referral tab shows only once the program is known to run: switched off in the panel, it is gone. */
export function useNavItems() {
  const enabled = useReferralQuery().data?.program.enabled;
  return NAV_ITEMS.filter((item) => item.key !== "referral" || enabled);
}
