import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import { ApiError } from "@shared/api/http";
import { Modal } from "@shared/ui/Modal";
import { Spinner } from "@shared/ui/Spinner";
import { ErrorCard } from "@shared/ui/ErrorCard";

import { BotLinkActions } from "@features/auth/ui/BotLinkActions";

import { linkApi } from "./api";

const POLL_MS = 2500;
const POLL_RETRIES = 3;

// a dropped connection (common right after switching back from Telegram on a phone) is retried;
// the API's own refusal (expired, declined) is final
const retryPoll = (failures: number, error: Error) =>
  failures < POLL_RETRIES && !(error instanceof ApiError && error.status < 500 && error.status !== 429);

// The bot asks to confirm; this tab polls and finishes the link, whichever browser Telegram would open.
function TelegramLinkBody({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const request = useMutation({ mutationFn: linkApi.telegramDeeplink });
  const { mutate } = request;
  // one start link per opening, even under StrictMode's double effect
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate();
  }, [mutate]);

  const token = request.data?.token;
  const check = useQuery({
    queryKey: ["telegram-link-check", token],
    queryFn: () => linkApi.telegramCheck(token!),
    enabled: !!token && !request.isPending,
    // the answer is spent once taken: never served from cache
    gcTime: 0,
    retry: retryPoll,
    refetchInterval: (query) => (query.state.data?.result || query.state.error ? false : POLL_MS),
  });
  const result = check.data?.result;
  useEffect(() => {
    if (!result) return;
    onClose();
    void navigate("/profile", { replace: true, state: { linkResult: result, linkKind: "TELEGRAM" } });
  }, [result, onClose, navigate]);

  const error = request.error ?? check.error;
  if (error) {
    return <ErrorCard error={error} onRetry={() => mutate()} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-foreground/80">{t("link.botConfirmHint")}</p>
      {request.data && !result ? (
        // an expired request comes back from the poll as an error with its own retry
        <BotLinkActions url={request.data.bot_url} onCancel={onClose} />
      ) : (
        <Spinner />
      )}
    </div>
  );
}

export function LinkTelegramDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal narrow icon={Send} open={open} onClose={onClose} title={t("link.telegramTitle")}>
      <TelegramLinkBody onClose={onClose} />
    </Modal>
  );
}
