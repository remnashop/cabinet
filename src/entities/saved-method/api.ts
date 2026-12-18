import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { SavedCard } from "@entities/plan/api";
import { apiDelete, apiGet } from "@shared/api/http";

export interface OwnSavedMethod extends SavedCard {
  id: number;
  expiry_month: number | null;
  expiry_year: number | null;
  // removing the card turns auto-renewal off for these
  auto_renew_subscription_ids: number[];
}

/** An older backend has no such route and answers 404: the same as no cards. */
export function useSavedMethodsQuery() {
  return useQuery({
    queryKey: ["saved-methods"],
    queryFn: ({ signal }) => apiGet<{ items: OwnSavedMethod[] }>("/saved-methods/me", signal).then((r) => r.items),
  });
}

export function useRemoveSavedMethod(onRemoved: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiDelete(`/saved-methods/me/${id}`),
    onSuccess: onRemoved,
    // after a refusal too: the card may be gone already
    onSettled: () =>
      Promise.all(
        ["saved-methods", "payment-methods", "auto-renew"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}
