import { QrCode as QrCodeIcon, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router";

import {
  invitedCount,
  useCreateReferralInvite,
  useReferralInvitesQuery,
  useReferralQuery,
  useResetReferralCode,
} from "@entities/referral/api";
import { useCabinetSettingsQuery } from "@entities/shop/api";
import { useAuthMethodsQuery } from "@features/auth/api";
import { inviteLinks } from "@features/referral/links";
import { getErrorMessage } from "@shared/api/http";
import { isMiniApp } from "@shared/telegram";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { Modal } from "@shared/ui/Modal";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { QrCode } from "@shared/ui/QrCode";
import { Skeleton } from "@shared/ui/Skeleton";
import { PageHeader } from "@widgets/page-header/PageHeader";
import { RedeemDaysDialog } from "@widgets/redeem-days/RedeemDaysDialog";
import { useSupport } from "@widgets/support/use-support";
import { CopyLinkField } from "@shared/ui/CopyLinkField";

import { InviteBlocks } from "./InviteBlocks";

export function ReferralPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const referral = useReferralQuery();
  const settings = useCabinetSettingsQuery();
  const methods = useAuthMethodsQuery();
  const [sheet, setSheet] = useState<"qr" | "days" | "reset" | null>(null);
  const support = useSupport();
  const resetCode = useResetReferralCode();
  const close = () => setSheet(null);
  const oneTime = referral.data?.program.link_mode === "ONE_TIME";
  const invites = useReferralInvitesQuery(oneTime);
  const createInvite = useCreateReferralInvite();
  const liveInvites = invites.data?.items ?? [];
  // the last link was spent or expired, now or while the page was open: a fresh one, so there's always one to share
  const noLiveInvite = oneTime && invites.isSuccess && liveInvites.length === 0;
  // one try per fetch of the list, so a failure doesn't loop: the next refresh or Retry tries again
  const [failedAt, setFailedAt] = useState<number | null>(null);
  const autoCreateFailed = failedAt === invites.dataUpdatedAt;
  const listedAt = invites.dataUpdatedAt;
  useEffect(() => {
    if (noLiveInvite && !createInvite.isPending && !autoCreateFailed) {
      createInvite.mutate(undefined, { onError: () => setFailedAt(listedAt) });
    }
  }, [noLiveInvite, createInvite, autoCreateFailed, listedAt]);

  const header = <PageHeader title={t("pages.referral")} backTo="/" navItem />;

  if (referral.isError && !referral.data) {
    return (
      <>
        {header}
        <ErrorCard round error={referral.error} onRetry={() => void referral.refetch()} />
      </>
    );
  }
  if (!referral.data) {
    return (
      <>
        {header}
        <div className="flex flex-col gap-5">
          <Skeleton round className="h-44" />
          <Skeleton round className="h-40" />
        </div>
      </>
    );
  }

  const { program, counts_by_level: counts } = referral.data;
  if (!program.enabled) {
    // the nav drops the tab; a bookmarked /invite goes home
    return <Navigate to="/" replace />;
  }

  // the same test as the login page: Mini App only means a friend can't sign in from the cabinet link
  const browserSignIn = !methods.data || methods.data.oauth.length > 0 || methods.data.email || methods.data.telegram_deeplink;
  // the newest one-time link, so the one "another link" just made is what gets shared
  const newestInvite = liveInvites.at(-1);
  const links = inviteLinks(
    oneTime ? (newestInvite?.token ?? null) : referral.data.referral_code,
    settings.data?.bot_username ?? null,
    browserSignIn ? window.location.origin : null,
  );
  // where the page is open decides the link: the Mini App invites to the bot, the web to the cabinet
  const miniApp = isMiniApp();
  const main = miniApp ? (links.bot ?? links.cabinet) : (links.cabinet ?? links.bot);
  // until the settings arrive the bot link is unknown: in the Mini App don't let Share/Copy/QR grab the cabinet link
  const linkFailed = oneTime && !newestInvite && (invites.isError || (autoCreateFailed && createInvite.isError));
  const linkPending = (miniApp && (settings.isPending || methods.isPending)) || (oneTime && !newestInvite && !linkFailed);
  const invited = invitedCount(counts);

  return (
    <>
      {header}
      <div className="flex flex-col gap-5">
        {linkFailed && (
          <ErrorCard
            block
            round
            error={invites.isError ? invites.error : createInvite.error}
            onRetry={() => {
              if (invites.isError) {
                void invites.refetch();
                return;
              }
              setFailedAt(null);
              createInvite.mutate(undefined, { onError: () => setFailedAt(listedAt) });
            }}
          />
        )}
        <InviteBlocks
          data={{
            program,
            main,
            links,
            linkPending,
            invited,
            points: referral.data.points,
            bonusDays: referral.data.bonus_days,
            countsByLevel: counts,
            oneTime:
              oneTime && newestInvite
                ? {
                    expiresAt: newestInvite.expires_at,
                    adding: createInvite.isPending,
                    error: createInvite.isError ? getErrorMessage(createInvite.error, t("errors.generic")) : null,
                    onAdd:
                      liveInvites.length < program.invite_max_active ? () => createInvite.mutate() : undefined,
                  }
                : undefined,
            onQr: () => setSheet("qr"),
            // a one-time link isn't reset: it expires, and "another link" makes a fresh one
            onResetCode: settings.data?.referral_reset_enabled && !oneTime
              ? () => {
                  resetCode.reset();
                  setSheet("reset");
                }
              : undefined,
            onRedeemDays: () => setSheet("days"),
            onWithdraw: support.available ? support.open : undefined,
            onInvited: () => void navigate("/invite/friends"),
          }}
        />
      </div>

      <RedeemDaysDialog open={sheet === "days"} onClose={close} bonusDays={referral.data.bonus_days} />
      {support.dialog}

      <ConfirmDialog
        open={sheet === "reset"}
        danger
        title={t("referral.resetCodeTitle")}
        text={t("referral.resetCodeWarning")}
        confirmLabel={t("referral.resetCodeConfirm")}
        icon={RefreshCw}
        pending={resetCode.isPending}
        error={
          resetCode.isError ? getErrorMessage(resetCode.error, t("errors.generic"), "referral.resetCodeCooldown") : null
        }
        onClose={close}
        onConfirm={() => resetCode.mutate(undefined, { onSuccess: close })}
      />

      <Modal
        narrow
        icon={QrCodeIcon}
        open={sheet === "qr"}
        onClose={close}
        title={t("referral.qr")}
      >
        {main && (
          <div className="flex flex-col items-center gap-4">
            <QrCode value={main} size="full" />
            <CopyLinkField url={main} caption={t("connect.tapToCopy")} />
          </div>
        )}
      </Modal>
    </>
  );
}
