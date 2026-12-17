import type { ComponentType, ReactNode } from "react";

interface InfoRowProps {
  icon?: ComponentType<{ className?: string }>;
  label: string;
  value: ReactNode;
  onClick?: () => void;
  /** the label and its icon in the foreground, not muted */
  bright?: boolean;
  /** the value keeps its width and a long label is cut instead (a document title) */
  fixedValue?: boolean;
}

/** "icon · label · value" row for Card variant="list". */
export function InfoRow({ icon: Icon, label, value, onClick, bright, fixedValue }: InfoRowProps) {
  const content = (
    <>
      <span
        className={`flex items-center gap-2.5 ${fixedValue ? "min-w-0" : "shrink-0"} ${bright ? "text-foreground" : "text-muted-foreground"}`}
      >
        {Icon && <Icon className="size-[15px] shrink-0" />}
        <span className="truncate text-xs">{label}</span>
      </span>
      <span
        className={`flex items-center gap-1.5 text-sm font-semibold text-foreground ${fixedValue ? "shrink-0" : "min-w-0"}`}
      >
        {value}
      </span>
    </>
  );
  const base =
    "flex h-9 w-full items-center justify-between gap-3 rounded-full px-2.5 text-left transition-colors hover:bg-white/[0.04]";
  return onClick ? (
    <button type="button" onClick={onClick} className={base}>
      {content}
    </button>
  ) : (
    <div className={base}>{content}</div>
  );
}
