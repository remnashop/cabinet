import { House } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ButtonLink } from "@shared/ui/ButtonLink";
import { FullScreenMessage } from "@widgets/full-screen/FullScreen";

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <FullScreenMessage code="404" title={t("pages.notFound")} text={t("pages.notFoundHint")}>
      <ButtonLink to="/" replace variant="glassSolid" size="lg" className="w-full">
        <House className="size-5" />
        {t("common.home")}
      </ButtonLink>
    </FullScreenMessage>
  );
}
