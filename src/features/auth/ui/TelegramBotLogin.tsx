import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useShownLegalLocale } from "@entities/legal/api";
import { authApi, completeLogin } from "@features/auth/api";
import { BOT_POLL_MS, retryBotPoll } from "@features/auth/bot-poll";
import { BotLinkActions } from "@features/auth/ui/BotLinkActions";
import { PROVIDER_ICONS } from "@features/auth/ui/provider-icons";
import { getErrorMessage } from "@shared/api/http";
import { Button } from "@shared/ui/Button";
import { FormError } from "@shared/ui/FormError";

// The bot asks to confirm and this tab polls until it does, so the session starts here whichever
// browser Telegram would open a link in.
export function TelegramBotLogin() {
  const { t } = useTranslation();
  const legal = useShownLegalLocale();
  const request = useMutation({ mutationFn: authApi.deeplink });

  const token = request.data?.token;
  const check = useQuery({
    queryKey: ["telegram-signin-check", token],
    queryFn: () => authApi.botCheck(token!, legal),
    enabled: !!token && !request.isPending,
    // the answer is spent once taken: never served from cache
    gcTime: 0,
    retry: retryBotPoll,
    refetchInterval: (query) => (query.state.data?.session || query.state.error ? false : BOT_POLL_MS),
  });
  const session = check.data?.session;
  useEffect(() => {
    if (session) completeLogin(session);
  }, [session]);

  if (request.isSuccess) {
    return (
      <div className="flex w-full flex-col gap-2">
        <BotLinkActions
          url={request.data.bot_url}
          renewing={request.isPending}
          onRenew={() => request.mutate()}
          hint={
            <p className="text-center text-sm text-muted-foreground">
              {t("auth.botConfirmHint")}
            </p>
          }
        />
        {check.isError && <FormError>{getErrorMessage(check.error, t("errors.generic"))}</FormError>}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <Button variant="glass" className="w-full" disabled={request.isPending} onClick={() => request.mutate()}>
        {PROVIDER_ICONS.telegram}
        {t("auth.botLogin")}
      </Button>
      {request.isError && <FormError>{getErrorMessage(request.error, t("errors.generic"))}</FormError>}
    </div>
  );
}
