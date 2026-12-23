import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Ripple } from "@shared/ui/Ripple";

/** A phone's progress: a segment per step, the steps behind dimmed. children: the app, at the end of the line under it. */
export function ProgressBar({ at, total, children }: { at: number; total: number; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="mt-3 flex flex-col gap-1 lg:hidden">
      <div className="flex gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-[5px] flex-1 rounded-full ${i === at ? "bg-primary" : i < at ? "bg-primary/45" : "bg-tint/10"}`} />
        ))}
      </div>
      <div className="flex min-h-8 items-center gap-2 text-xs font-semibold">
        <span className="shrink-0">{t("connect.stepOf", { n: at + 1, total })}</span>
        {children}
      </div>
    </div>
  );
}

/** The computer's list of the guide's steps: the ones behind ticked, the current one in the accent; any can be opened. */
export function StepList({ caption, titles, at, onPick }: { caption: string; titles: string[]; at: number; onPick: (at: number) => void }) {
  return (
    <div className="flex flex-1 flex-col gap-1 rounded-card glass-panel p-4">
      <span className="px-2 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{caption}</span>
      {titles.map((title, i) => (
        <button
          key={i}
          type="button"
          onClick={() => onPick(i)}
          className="relative flex items-center gap-3 rounded-3xl p-2 text-left transition-colors hover:bg-tint/[0.04]"
        >
          <Ripple />
          <span
            className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
              i === at ? "bg-primary text-primary-foreground" : i < at ? "bg-primary/15 text-primary" : "bg-tint/[0.08] text-muted-foreground"
            }`}
          >
            {i < at ? <Check className="size-4" /> : i + 1}
          </span>
          <span className={`min-w-0 text-sm wrap-anywhere ${i === at ? "font-bold" : "text-muted-foreground"}`}>{title}</span>
        </button>
      ))}
    </div>
  );
}
