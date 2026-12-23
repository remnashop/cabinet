import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ConnectApp } from "@entities/connect-guide/api";
import { Ripple } from "@shared/ui/Ripple";

function Initial({ name }: { name: string }) {
  return (
    <span className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-accent text-lg font-bold text-primary">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** The app being set up, and the way to another one. */
export function AppRow({ app, onChange }: { app: ConnectApp; onChange: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex w-full items-center gap-3 rounded-full glass-panel py-3 pr-4 pl-3">
      <Initial name={app.name} />
      <span className="flex min-w-0 flex-1 flex-col leading-snug">
        <span className="truncate text-base font-bold">{app.name}</span>
        <span className={`text-xs ${app.featured ? "text-primary" : "text-muted-foreground"}`}>
          {t(app.featured ? "connect.recommended" : "connect.app")}
        </span>
      </span>
      <button
        type="button"
        onClick={onChange}
        className="relative h-9 shrink-0 rounded-full bg-tint/[0.08] px-3.5 text-sm font-semibold transition-colors hover:bg-tint/[0.12]"
      >
        <Ripple />
        {t("connect.change")}
      </button>
    </div>
  );
}

/** The same on a phone: a line's end, there on every step. */
export function AppLine({ app, onChange }: { app: ConnectApp; onChange: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <span className="ml-auto min-w-0 truncate text-muted-foreground">{app.name}</span>
      <button type="button" onClick={onChange} className="relative h-8 shrink-0 rounded-full bg-tint/[0.08] px-3 transition-colors hover:bg-tint/[0.12]">
        <Ripple />
        {t("connect.change")}
      </button>
    </>
  );
}

/** Every app of the platform, the recommended one first. */
export function AppPicker({ apps, current, onPick }: { apps: ConnectApp[]; current: string; onPick: (app: ConnectApp) => void }) {
  const { t } = useTranslation();
  const recommended = apps.find((app) => app.featured);
  const others = apps.filter((app) => app !== recommended);
  const item = (app: ConnectApp) => (
    <button
      key={app.id}
      type="button"
      onClick={() => onPick(app)}
      className={`relative flex w-full items-center gap-3 rounded-full py-3 pr-4 pl-3 text-left transition-colors ${
        app.id === current ? "bg-accent inset-ring-[1.5px] inset-ring-primary" : "glass-panel hover:bg-tint/[0.06]"
      }`}
    >
      <Ripple />
      <Initial name={app.name} />
      <span className="min-w-0 flex-1 truncate text-base font-bold">{app.name}</span>
      {app === recommended ? (
        <span className="shrink-0 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">{t("connect.recommended")}</span>
      ) : (
        <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
      )}
    </button>
  );
  return (
    <>
      <div className="flex flex-col gap-2 px-3 text-center">
        <h2 className="text-xl font-bold tracking-tight">{t("connect.pickApp")}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t(recommended ? "connect.pickAppHintRecommended" : "connect.pickAppHint")}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {recommended && item(recommended)}
        {recommended && others.length > 0 && (
          <span className="mt-3 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("connect.otherApps")}</span>
        )}
        {others.map(item)}
      </div>
    </>
  );
}
