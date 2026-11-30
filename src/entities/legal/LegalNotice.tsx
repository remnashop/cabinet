import { Fragment, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useLegalDocumentsQuery, type LegalKind } from "@entities/legal/api";
import { LegalDocumentDialog } from "@shared/ui/LegalDocumentDialog";

const SLOT = "\u0000";

type NoticeDocument = { key: string; link: string; title: string; body: string; icon?: LucideIcon };

/** "By continuing you accept [..] and [..]" for the given kinds and `extra`; nothing when there is none. */
export function LegalNotice({
  kinds,
  message,
  extra = null,
}: {
  kinds: LegalKind[];
  message: "loginNotice" | "payNotice" | "enableNotice";
  extra?: NoticeDocument | null;
}) {
  const { t } = useTranslation();
  const documents = useLegalDocumentsQuery();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const shown: NoticeDocument[] = kinds.flatMap((kind) => {
    const doc = documents.data?.items.find((d) => d.kind === kind);
    return doc ? [{ key: doc.kind, link: t(`legal.link.${doc.kind}`), title: doc.title, body: doc.body }] : [];
  });
  if (extra) shown.push(extra);
  if (!shown.length) return null;
  const [before, after = ""] = t(`legal.${message}`, { documents: SLOT }).split(SLOT);
  return (
    <>
      <p className="text-center text-xs text-muted-foreground">
        {before}
        {shown.map((doc, i) => (
          <Fragment key={doc.key}>
            {i > 0 && (i === shown.length - 1 ? t("legal.and") : ", ")}
            <button type="button" className="underline" onClick={() => setOpenKey(doc.key)}>
              {doc.link}
            </button>
          </Fragment>
        ))}
        {after}
      </p>
      <LegalDocumentDialog document={shown.find((d) => d.key === openKey) ?? null} onClose={() => setOpenKey(null)} />
    </>
  );
}
