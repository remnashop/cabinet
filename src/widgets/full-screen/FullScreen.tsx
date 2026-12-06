import { CircleAlert, CircleX, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useBrandName } from "@entities/appearance/api";
import { BrandMark } from "@entities/appearance/BrandMark";

/** Centered column for screens outside the shell: splash, sign-in, errors. */
export function FullScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[var(--tg-viewport-stable-height,100dvh)] items-center justify-center px-4 pt-[var(--safe-top)] pb-[var(--safe-bottom)]">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">{children}</div>
    </div>
  );
}

const TONE_TEXT = { error: "text-error", warning: "text-warning" } as const;
const ICON_CLASS = "size-28 lg:size-56";

/** A screen that only says something: its title, a line under it, the way on below, with the shop's brand on top.
 *  tone: an error's or a warning's mark in the left half; icon: another mark (a state that is neither); code: a code
 *  drawn there instead (404). Without any of them the shop's mark stands there. */
export function FullScreenMessage({
  tone,
  icon,
  code,
  title,
  text,
  children,
}: {
  tone?: keyof typeof TONE_TEXT;
  icon?: LucideIcon;
  code?: string;
  title: string;
  text?: string | null;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const brandName = useBrandName();
  const Icon = icon ?? (tone === "error" ? CircleX : tone === "warning" ? CircleAlert : null);
  const mark = code ? (
    <span className="font-mono text-8xl leading-none font-black tracking-tighter lg:text-[13rem]">{code}</span>
  ) : Icon ? (
    <Icon className={ICON_CLASS} strokeWidth={1.25} />
  ) : (
    <BrandMark className={ICON_CLASS} />
  );
  const eyebrow = code
    ? t("errors.eyebrowCode", { code })
    : tone === "error"
      ? t("errors.eyebrowError")
      : tone === "warning"
        ? t("errors.eyebrowWarning")
        : undefined;

  return (
    <div className="flex min-h-[var(--tg-viewport-stable-height,100dvh)] flex-col px-4 pt-[var(--safe-top)] pb-[var(--safe-bottom)] lg:px-0">
      <div className="flex items-center gap-2 py-4 text-sm font-semibold text-foreground lg:px-10">
        <BrandMark className="size-7 text-primary" />
        {brandName}
      </div>
      {/* the mark centered in the left half, the words in the right one; stacked and centered on a phone */}
      <div className="grid flex-1 content-center items-center gap-8 py-10 pb-16 lg:grid-cols-2 lg:gap-0">
        <div className={`flex select-none justify-center drop-shadow-[0_0_40px_currentColor] ${tone ? TONE_TEXT[tone] : "text-primary"}`}>
          {mark}
        </div>
        <div className="flex flex-col items-center gap-4 text-center lg:max-w-md lg:items-start lg:border-l lg:border-white/10 lg:pl-12 lg:text-left">
          {eyebrow && (
            <span className={`text-xs font-semibold uppercase tracking-wide ${tone ? TONE_TEXT[tone] : "text-primary"}`}>
              {eyebrow}
            </span>
          )}
          <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">{title}</h1>
          {text && <p className="text-base text-muted-foreground">{text}</p>}
          {children && <div className="mt-2 flex w-full max-w-sm flex-col items-center gap-2 lg:items-start">{children}</div>}
        </div>
      </div>
    </div>
  );
}
