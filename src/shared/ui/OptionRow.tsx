import { useContext, type ReactNode } from "react";

import { DialogContext, useSurface } from "./surface";
import { Ripple } from "./Ripple";

/** One choice of several: a bordered row, the picked one in the accent. aside: on the right, e.g. a price. A pill on a
 *  page, as every list row; a dialog's 12px plate inside one. */
export function OptionRow({
  selected,
  disabled,
  onClick,
  children,
  aside,
}: {
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const { shape, fill } = useSurface();
  const inDialog = useContext(DialogContext);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`relative flex w-full items-center justify-between gap-3 ${inDialog ? shape : "rounded-full"} px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        selected
          ? "border border-primary/45 bg-primary/10"
          : // the page's glass draws its edge with a shadow: a clear border keeps the row's size when it's picked
            `${inDialog ? "" : "border border-transparent"} ${fill} enabled:hover:bg-white/[0.06]`
      }`}
    >
      <Ripple />
      {children}
      {aside !== undefined && <span className="shrink-0 text-sm font-semibold">{aside}</span>}
    </button>
  );
}
