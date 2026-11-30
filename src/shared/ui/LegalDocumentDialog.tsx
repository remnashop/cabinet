import type { LucideIcon } from "lucide-react";
import Markdown from "react-markdown";

import { Modal } from "@shared/ui/Modal";

/** Document text; raw HTML in the Markdown is dropped. */
export function LegalMarkdown({ children }: { children: string }) {
  return (
    <div className="text-sm leading-relaxed [&_a]:underline [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mb-3">
      <Markdown skipHtml>{children}</Markdown>
    </div>
  );
}

export function LegalDocumentDialog({
  document,
  onClose,
}: {
  /** icon: the header's circle, for a document that has one of its own */
  document: { title: string; body: string; icon?: LucideIcon } | null;
  onClose: () => void;
}) {
  return (
    <Modal
      fullScreen
      open={document !== null}
      onClose={onClose}
      title={document?.title ?? ""}
      icon={document?.icon}
    >
      {document && <LegalMarkdown>{document.body}</LegalMarkdown>}
    </Modal>
  );
}
