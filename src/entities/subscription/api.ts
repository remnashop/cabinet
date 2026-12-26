import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { RecurringTerms } from "@entities/plan/api";
import { apiDelete, apiGet, apiPost, apiPut } from "@shared/api/http";
import { isMiniApp } from "@shared/telegram";

export type SubscriptionStatus = "ACTIVE" | "LIMITED" | "EXPIRED" | "DISABLED" | "DELETED";
export type HoldReason = "TORRENT" | "SHARING" | "ABUSE" | "PAYMENT_REVIEW" | "OTHER";

export interface OwnSubscription {
  id: number;
  status: SubscriptionStatus;
  is_trial: boolean;
  expire_at: string;
  url: string;
  // whole GB, 0 = unlimited
  effective_traffic_limit: number;
  effective_device_limit: number;
  traffic_limit_strategy: string;
  plan_name: string;
  // absent on older backends
  plan_icon_emoji_id?: string | null;
  plan_icon_emoji_fallback?: string | null;
  // external squad the guide is picked by, absent on older backends
  external_squad?: string | null;
  plan_id: number;
  // the terms it was sold with: a paid renewal moves it to the plan's current ones
  plan_traffic_limit: number;
  plan_device_limit: number;
  plan_traffic_limit_strategy: string;
  // bytes, null = unknown
  used_traffic: number | null;
  // the last "delete all devices", what the shop's cooldown counts from
  device_all_reset_at: string | null;
  link_reset_at: string | null;
  // a trial the bot paused when its owner left the required channel; rejoining resumes it
  paused_by_channel_leave: boolean;
  // the backend's signature over url: what the connect page's browser hop is vouched for with
  connect_signature: string;
  // expired, but the panel keeps a reduced config until then; absent on older backends
  grace_until?: string | null;
  // an admin's pause, absent on older backends; no end date: until lifted by hand
  held?: boolean;
  hold_until?: string | null;
  hold_reason?: HoldReason | null;
  // only what the shop chose to tell the customer
  hold_comment?: string | null;
}

export interface Trial {
  is_available: boolean;
  plan_id: number | null;
  plan_name: string | null;
  duration_days: number | null;
  // a paid trial isn't activated: it's bought at checkout by plan_id, its one duration priced below
  is_free: boolean;
  price: string | null;
  currency: string | null;
  prices: { currency: string; price: string }[];
  // absent on older backends
  traffic_limit?: number | null;
  device_limit?: number | null;
  icon_emoji_id?: string | null;
  icon_emoji_fallback?: string | null;
}

export interface Device {
  hwid: string;
  // the customer's own name for it, kept by the shop
  name: string | null;
  platform: string | null;
  os_version: string | null;
  device_model: string | null;
  // the client app and its version, read off the user agent
  app: string | null;
  user_agent: string | null;
  created_at: string;
}

export function useSubscriptionsQuery() {
  return useQuery({
    queryKey: ["subscriptions"],
    queryFn: ({ signal }) => apiGet<{ items: OwnSubscription[]; total: number }>("/subscriptions/me", signal),
  });
}

export function useTrialQuery() {
  return useQuery({
    queryKey: ["trial"],
    queryFn: ({ signal }) => apiGet<Trial>("/subscriptions/me/trial", signal),
  });
}

export function useDevicesQuery(subscriptionId: number | null) {
  return useQuery({
    queryKey: ["devices", subscriptionId],
    queryFn: ({ signal }) =>
      apiGet<{ items: Device[]; total: number }>(`/subscriptions/me/${subscriptionId}/devices`, signal),
    enabled: subscriptionId !== null,
  });
}

// the device count and the link live on the subscription too, so both caches go stale
function useSubscriptionMutation<V extends { subscriptionId: number }>(fn: (variables: V) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (_data, { subscriptionId }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["subscriptions"] }),
        client.invalidateQueries({ queryKey: ["devices", subscriptionId] }),
      ]),
  });
}

export function useDeleteDevice() {
  return useSubscriptionMutation(({ subscriptionId, hwid }: { subscriptionId: number; hwid: string }) =>
    apiDelete(`/subscriptions/me/${subscriptionId}/devices/${encodeURIComponent(hwid)}`),
  );
}

/** an empty name drops the customer's own, the device's model shows again */
export function useRenameDevice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ subscriptionId, hwid, name }: { subscriptionId: number; hwid: string; name: string }) => {
      const path = `/subscriptions/me/${subscriptionId}/devices/${encodeURIComponent(hwid)}/name`;
      return name ? apiPut(path, { name }) : apiDelete(path);
    },
    onSuccess: (_data, { subscriptionId }) => client.invalidateQueries({ queryKey: ["devices", subscriptionId] }),
  });
}

export function useDeleteAllDevices() {
  return useSubscriptionMutation(({ subscriptionId }: { subscriptionId: number }) =>
    apiPost(`/subscriptions/me/${subscriptionId}/devices/bulk/delete`, {}),
  );
}

export function useReissue() {
  return useSubscriptionMutation(({ subscriptionId }: { subscriptionId: number }) =>
    apiPost(`/subscriptions/me/${subscriptionId}/actions/reissue`, {}),
  );
}

export function useActivateTrial() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<OwnSubscription, object>("/subscriptions/me/actions/activate-trial", { mini_app: isMiniApp() }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["subscriptions"] }),
        client.invalidateQueries({ queryKey: ["trial"] }),
      ]),
  });
}

export interface AutoRenewState {
  subscription_id: number;
  terms: RecurringTerms | null;
  accepted_terms: RecurringTerms | null;
  enabled: boolean;
  available: boolean;
  customer_disabled: boolean;
  can_disable: boolean;
  paused: boolean;
  retrying: boolean;
  payment_pending: boolean;
  payment_in_flight: boolean;
  next_payment_at: string | null;
  next_retry_at: string | null;
  amount_limit: string | null;
  currency: string | null;
  duration_days: number | null;
  last_error: string | null;
}

const autoRenewKey = (subscriptionId: number) => ["auto-renew", subscriptionId];

/** null: no subscription to ask about, nothing is fetched */
export function useAutoRenewQuery(subscriptionId: number | null) {
  return useQuery({
    queryKey: autoRenewKey(subscriptionId ?? 0),
    enabled: subscriptionId !== null,
    queryFn: ({ signal }) =>
      apiGet<AutoRenewState>(`/subscriptions/me/${subscriptionId}/auto-renew`, signal),
  });
}

export function useSetAutoRenew(subscriptionId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { enabled: boolean; terms_id?: string }) =>
      apiPut<AutoRenewState, typeof body>(`/subscriptions/me/${subscriptionId}/auto-renew`, body),
    onSuccess: (state) => {
      queryClient.setQueryData(autoRenewKey(subscriptionId), state);
      // a card names the subscriptions it renews
      void queryClient.invalidateQueries({ queryKey: ["saved-methods"] });
    },
  });
}
