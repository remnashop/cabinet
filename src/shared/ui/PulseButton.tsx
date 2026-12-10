import type { ReactNode } from "react";
import { Link } from "react-router";

import { haptic } from "@shared/telegram";

import { Button } from "./Button";
import { buttonClass } from "./button-class";
import { Ripple } from "./Ripple";

/**
 * The one action to take: a solid lg button whose glow flares and fades (animate-glow-pulse, on a wrapper: the
 * primitive's className is layout only). href: an anchor, which an app scheme needs; to: a route in the cabinet.
 */
export function PulseButton({
  onClick,
  href,
  to,
  disabled,
  dimmed,
  type,
  className = "",
  children,
}: {
  onClick?: () => void;
  href?: string;
  to?: string;
  /** a button that can't act yet: no glow calling to it */
  disabled?: boolean;
  /** looks off but still takes the tap, which shows what's missing */
  dimmed?: boolean;
  /** submit: a form's own button, so Enter in its field acts too */
  type?: "button" | "submit";
  className?: string;
  children: ReactNode;
}) {
  const linkProps = { onClick: () => haptic(), className: buttonClass("glassSolid", "lg") };
  return (
    <div
      className={`flex flex-col rounded-full transition-opacity ${disabled || dimmed ? "" : "motion-safe:animate-glow-pulse"} ${dimmed ? "opacity-50" : ""} ${className}`}
    >
      {to ? (
        <Link to={to} {...linkProps}>
          <Ripple />
          {children}
        </Link>
      ) : href ? (
        <a href={href} {...linkProps}>
          <Ripple />
          {children}
        </a>
      ) : (
        <Button type={type} variant="glassSolid" size="lg" disabled={disabled} onClick={onClick}>
          {children}
        </Button>
      )}
    </div>
  );
}
