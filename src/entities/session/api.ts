import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { apiGet, apiPatch } from "@shared/api/http";
import type { SupportedLanguage } from "@shared/i18n";

export interface Me {
  id: number;
  name: string;
  email: string | null;
  role: "USER" | "ADMIN" | "OWNER" | "SYSTEM";
  telegram_id: number | null;
  username: string | null;
  language: string;
  created_at: string | null;
  // Decimal string, e.g. "120.00"
  points: string;
  bonus_days: number;
  // percents; 0 = none
  personal_discount: number;
  purchase_discount: number;
  loyalty_discount: number;
  // the site-review account: no email to ask for, no sign-in methods to link; absent on older backends
  is_review_account?: boolean;
}

/** The biggest of the user's three discounts, percent; 0 = none. */
export function maxDiscount(me: Me): number {
  return Math.max(me.personal_discount, me.purchase_discount, me.loyalty_discount);
}

/** The shop requires an email and this customer has none; staff link theirs in the dashboard, the cabinet refuses them. */
export function lacksRequiredEmail(emailRequired: boolean | undefined, me: Me | undefined): boolean {
  return Boolean(emailRequired && me && me.role === "USER" && !me.email && !me.is_review_account);
}

export function useMeQuery() {
  return useQuery({ queryKey: ["me"], queryFn: ({ signal }) => apiGet<Me>("/users/me", signal) });
}

/** Saves the language on the server (bot and email texts follow it), then switches the UI. */
export function useChangeLanguage(onDone?: () => void) {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (language: SupportedLanguage) => apiPatch("/users/me", { language }),
    onSuccess: async (_, language) => {
      await i18n.changeLanguage(language);
      // plan names come in the user's language, and the answer carries raw discounts: refetch all,
      // without holding the menu open until every query is back
      void queryClient.invalidateQueries();
      onDone?.();
    },
  });
}
