import { House, QrCode } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";

import { useConnectGuideQuery } from "@entities/connect-guide/api";
import { useSubscriptionsQuery } from "@entities/subscription/api";
import { Modal } from "@shared/ui/Modal";
import { ButtonLink } from "@shared/ui/ButtonLink";
import { Card } from "@shared/ui/Card";
import { ErrorCard } from "@shared/ui/ErrorCard";
import { PageEmpty } from "@shared/ui/PageEmpty";
import { Skeleton } from "@shared/ui/Skeleton";
import { PageHeader } from "@widgets/page-header/PageHeader";

import { GuideView } from "./GuideView";
import { LinkPanel } from "./LinkPanel";

export function ConnectPage() {
  const { t } = useTranslation();
  const id = Number(useParams().id);
  const subscriptions = useSubscriptionsQuery();
  // never another subscription's link in place of the one asked for
  const subscription = subscriptions.data?.items.find((s) => s.id === id);
  // waits for the subscription so the squad's guide is fetched, not the primary one first
  const guide = useConnectGuideQuery(subscription?.external_squad, subscription !== undefined);
  const [linkOpen, setLinkOpen] = useState(false);

  const header = <PageHeader title={t("connect.title")} backTo="/" />;

  if (subscriptions.isError && !subscriptions.data) {
    return (
      <>
        {header}
        <ErrorCard round error={subscriptions.error} onRetry={() => void subscriptions.refetch()} />
      </>
    );
  }
  if (!subscriptions.data || (subscription && guide.isPending)) {
    return (
      <>
        {header}
        <Skeleton round className="h-72" />
      </>
    );
  }
  if (!subscription) {
    return (
      <>
        {header}
        <PageEmpty warning title={t("connect.notFound")} text={t("connect.notFoundHint")}>
          <ButtonLink to="/" variant="glassSolid" size="lg" className="w-full">
            <House className="size-5" />
            {t("common.home")}
          </ButtonLink>
        </PageEmpty>
      </>
    );
  }

  // didn't load, switched off or empty in the dashboard: the plain link page still connects
  if (!guide.data?.platforms.length) {
    return (
      <>
        {header}
        <Card round>
          <LinkPanel subscription={subscription} />
        </Card>
      </>
    );
  }

  // the guide draws its own header: its back walks the wizard's steps
  return (
    <>
      <GuideView
        guide={guide.data}
        subscription={subscription}
        onShowLink={() => setLinkOpen(true)}
      />
      <Modal
        narrow
        icon={QrCode}
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title={t("connect.linkAndQr")}
      >
        <LinkPanel subscription={subscription} dialog />
      </Modal>
    </>
  );
}
