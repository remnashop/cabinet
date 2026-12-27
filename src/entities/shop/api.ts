import { useQuery } from "@tanstack/react-query";

import { apiGet } from "@shared/api/http";

export interface CabinetSettings {
  max_active_subscriptions: number | null;
  device_single_reset_enabled: boolean;
  device_all_reset_enabled: boolean;
  device_all_reset_cooldown_hours: number;
  // false: "delete all" keeps the subscription link; absent on a backend before the setting, which always changes it
  device_all_reset_changes_link?: boolean;
  link_reset_enabled: boolean;
  referral_reset_enabled: boolean;
  bot_username: string | null;
  // the channel the bot requires; null without a bot or the requirement
  channel_url: string | null;
  // where support is: a Telegram username without "@", an https page; null = not set
  support_telegram: string | null;
  support_url: string | null;
  support_tickets_enabled?: boolean;
  payments_enabled: boolean;
}

export function useCabinetSettingsQuery() {
  return useQuery({
    queryKey: ["cabinet-settings"],
    queryFn: ({ signal }) => apiGet<CabinetSettings>("/shop/public-settings", signal),
  });
}

/** Older shops offer external contacts only. */
export function useSupportLinks(): { telegram: string | null; web: string | null; tickets: boolean } {
  const settings = useCabinetSettingsQuery();
  const username = settings.data?.support_telegram ?? null;
  return {
    telegram: username ? `https://t.me/${username}` : null,
    web: settings.data?.support_url ?? null,
    tickets: settings.data?.support_tickets_enabled === true,
  };
}
