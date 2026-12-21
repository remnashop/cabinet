import { ChevronRight, Clock, Gift, Smartphone, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { ParseKeys } from "i18next";
import { Link } from "react-router";

import { BrandMark } from "@entities/appearance/BrandMark";
import { PlanIcon } from "@entities/plan/PlanIcon";
import { useCabinetSettingsQuery } from "@entities/shop/api";
import type { OwnSubscription } from "@entities/subscription/api";
import type { CardNotice } from "@entities/subscription/lib";
import {
  cardAlert,
  cardNotice,
  daysAlert,
  inGrace,
  isSwitchedOff,
  isUnlimited,
  subscriptionNumber,
  timeLeft,
  trafficAlert,
  trafficOut,
  trafficRatio,
} from "@entities/subscription/lib";
import { formatBytes, formatDate, formatGb, GB } from "@shared/lib/format";
import { isMiniApp, openExternal } from "@shared/telegram";
import { Ripple } from "@shared/ui/Ripple";

// a card needing attention (cardAlert) says so with its texts and the strip; only a selected card that's fine gets a
// long primary arc running slowly round it (.glow, a still contour with reduced motion)
const SELECTED_EDGE = "glow [--glow-duration:5s] [--glow-from:0%] motion-reduce:ring-2 motion-reduce:ring-primary";

// one palette for the days, the traffic and the strip: white while fine
const TEXT_TONE = { ok: "", warning: "text-warning", error: "text-error" };
const BAR_TONE = {
  ok: "bg-success shadow-[0_0_10px_var(--color-success)]",
  warning: "bg-warning shadow-[0_0_10px_var(--color-warning)]",
  error: "bg-error shadow-[0_0_10px_var(--color-error)]",
};
const DOT_TONE = { ok: "bg-tint/50", warning: "bg-warning", error: "bg-error" };
// the strip's highlight (.glow) in the alert's color; a disabled or deleted one has nothing to hurry about
const RING_TONE = {
  ok: "",
  warning: "glow [--ring-color:var(--color-warning)]",
  error: "glow [--ring-color:var(--color-error)]",
};

// what the strip asks for under its title: keep access while it lasts, get it back once lost
const NOTICE_HINT: Record<CardNotice, "keepUntil" | "keep" | "back" | "channel" | "disabled" | null> = {
  deleted: null,
  disabled: "disabled",
  expiredTraffic: "back",
  expired: "back",
  trafficOut: "back",
  bothSoon: "keepUntil",
  daysSoon: "keepUntil",
  trafficSoon: "keep",
};

/** The strip's second line: the grace's end while it lasts, else what the notice asks for. */
function noticeHint(sub: OwnSubscription, notice: CardNotice, channel: string | null, now: Date) {
  if (channel) return "channel";
  if (inGrace(sub, now)) return isUnlimited({ expire_at: sub.grace_until! }) ? "graceForever" : "grace";
  return NOTICE_HINT[notice];
}

// "ends in N days" turns to hours, then minutes, as the time left does
function noticeKey(sub: OwnSubscription, notice: CardNotice, left: ReturnType<typeof timeLeft>, channel: string | null) {
  if (channel) return "channelPaused";
  if (notice === "disabled" && sub.held && sub.hold_until) return "heldUntil";
  return notice === "daysSoon" ? (`${left.unit}Soon` as const) : notice;
}

/** The pause's reason and the shop's comment, in place of "contact support"; null when the shop gave neither. */
function useHoldHint(sub: OwnSubscription): string | null {
  const { t } = useTranslation();
  if (sub.status !== "DISABLED" || !sub.held) return null;
  const reason = sub.hold_reason && sub.hold_reason !== "OTHER" ? t(`home.holdReason.${sub.hold_reason}`) : null;
  return [reason, sub.hold_comment].filter(Boolean).join(". ") || null;
}

/** The strip's title, with the pause's end when it has one. */
function NoticeTitle({ sub, notice, left, channel, date, tone }: {
  sub: OwnSubscription;
  notice: CardNotice;
  left: ReturnType<typeof timeLeft>;
  channel: string | null;
  date: string;
  tone: string;
}) {
  const { t, i18n } = useTranslation();
  const until = sub.hold_until ? formatDate(sub.hold_until, i18n.language) : undefined;
  return (
    <span className={`text-sm font-bold ${tone}`}>
      {t(`home.notice.${noticeKey(sub, notice, left, channel)}`, { count: left.count, date, until })}
    </span>
  );
}

/** The required channel's link when the bot paused this trial for leaving it; only in the Mini App, with a bot. */
function usePausedChannel(sub: OwnSubscription): string | null {
  const settings = useCabinetSettingsQuery();
  if (!isMiniApp() || sub.status !== "DISABLED" || !sub.paused_by_channel_leave) return null;
  return settings.data?.bot_username ? settings.data.channel_url : null;
}

interface SubscriptionCardProps {
  sub: OwnSubscription;
  devicesUsed?: number;
  /** a short card for pickers: header and days only */
  compact?: boolean;
  /** the strip stands under the card instead (NoticeBar), as in the slider */
  noticeApart?: boolean;
  /** the card picked in a row, or the only one: its edge runs */
  selected?: boolean;
  /** actions at the card's foot, under the pills */
  children?: ReactNode;
}

/**
 * A subscription styled as a bank card; a strip at its foot says what's wrong, if anything. Its height is its
 * content's, so the strip never needs room carved out of a fixed shape.
 */
export function SubscriptionCard({ sub: given, devicesUsed, compact, noticeApart, selected, children }: SubscriptionCardProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  // fixed per mount: the day count needn't tick while the page is open
  const [now] = useState(() => new Date());
  const sub = withoutGraceUsage(given, now);
  const ratio = trafficRatio(sub.used_traffic, sub.effective_traffic_limit);
  const deviceLimit = sub.effective_device_limit === 0 ? "∞" : String(sub.effective_device_limit);
  const Icon = sub.is_trial ? Gift : Zap;
  const left = timeLeft(sub.expire_at, now);
  const daysTone = daysAlert(sub, now) ?? "ok";
  const trafficTone = trafficAlert(sub) ?? "ok";
  const notice = compact ? null : cardNotice(sub, now);
  const channel = usePausedChannel(sub);
  const holdHint = useHoldHint(sub);
  // a disabled or deleted card says so on its strip but has no alert edge: there is nothing to act on in time
  const alert = isSwitchedOff(notice) ? null : cardAlert(sub, now);
  const hint = notice && noticeHint(sub, notice, channel, now);
  // no access any more (to get back, or disabled, deleted): its texts go grey, the alert's colors stay
  const inactive = hint === "back" || isSwitchedOff(notice);
  const date = formatDate(sub.expire_at, locale);

  // the edge is drawn round a wrapper: the card itself clips to its corners. Below lg the card's contents grow with its
  // width (cqw), from a 358px card (a 390px phone) on, so a wide phone's taller card isn't left half empty; the clamps'
  // minimums are the sizes it had, and lg puts them back for the three-across desktop row
  return (
    <div className={`@container/card relative h-full w-full rounded-subscription ${selected && !alert ? SELECTED_EDGE : ""}`}>
      <div
        className={`relative flex h-full w-full flex-col overflow-hidden rounded-subscription border border-tint/[0.14] bg-tint/[0.06] backdrop-blur-xl backdrop-saturate-150 ${
          inactive ? "text-muted-foreground" : "text-foreground"
        }`}
      >
        <BrandMark className="pointer-events-none absolute -right-5 -bottom-5 size-36 opacity-[0.04]" />

        <div className="relative flex flex-1 flex-col gap-[clamp(12px,3.35cqw,18px)] px-[clamp(18px,5cqw,28px)] py-[clamp(16px,4.5cqw,24px)] lg:gap-3 lg:px-[18px] lg:py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[length:clamp(14px,3.9cqw,19px)] font-semibold lg:text-sm">
              <PlanIcon
                id={sub.plan_icon_emoji_id}
                glyph={sub.plan_icon_emoji_fallback}
                className="size-[clamp(16px,4.5cqw,22px)] shrink-0 lg:size-4"
                fallback={<Icon className="size-[clamp(16px,4.5cqw,22px)] shrink-0 lg:size-4" />}
              />
              <span className="truncate">{sub.plan_name}</span>
            </div>
            <span className="shrink-0 font-mono text-[length:clamp(12px,3.35cqw,16px)] tracking-[0.12em] text-muted-foreground lg:text-xs">
              {subscriptionNumber(sub.id)}
            </span>
          </div>

          {/* what's left of the traffic, large; the bar shrinks as it's used. With the pills under it, at the foot: a card
              stretched to the slider's height gets the room under its header. The lone desktop card (over 400px, beside
              the tiles) has much more of it: the traffic rises 24px off the pills */}
          {!compact && (
            <div className="mt-auto flex flex-col lg:@min-[400px]/card:mb-6 gap-[clamp(6px,1.7cqw,9px)] lg:gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-[length:clamp(26px,7.3cqw,40px)] shrink-0 whitespace-nowrap font-bold leading-[1.1] tracking-tight lg:text-2xl ${TEXT_TONE[trafficTone]}`}>
                  {sub.effective_traffic_limit === 0
                    ? "∞"
                    : sub.used_traffic === null
                      ? formatGb(sub.effective_traffic_limit, locale)
                      : formatBytes(Math.max(0, sub.effective_traffic_limit * GB - sub.used_traffic), locale)}
                </span>
                {ratio !== null && sub.used_traffic !== null && (
                  <span className="min-w-0 truncate text-[length:clamp(13px,3.65cqw,18px)] font-bold lg:text-xs lg:@min-[340px]/card:text-sm">
                    {t("home.trafficUsed", { value: formatBytes(sub.used_traffic, locale) })}
                  </span>
                )}
              </div>
              {ratio !== null && (
                <div className="h-[clamp(10px,2.8cqw,14px)] overflow-hidden rounded-full bg-black/[0.28] lg:h-2.5">
                  <div className={`h-full rounded-full ${inactive ? "bg-tint/25" : BAR_TONE[trafficTone]}`} style={{ width: `${(1 - ratio) * 100}%` }} />
                </div>
              )}
              {/* used up: nothing "left of" it to speak of, the strip says why; the empty line keeps the traffic where
                  it stands on the other cards */}
              <div className="text-[length:clamp(12px,3.35cqw,16px)] text-muted-foreground lg:text-xs">
                {trafficOut(sub)
                  ? " "
                  : sub.effective_traffic_limit === 0
                    ? t("home.trafficUnlimited")
                    : ratio === null
                      ? t("home.trafficLimit")
                      : t("home.trafficLeftOf", { limit: formatGb(sub.effective_traffic_limit, locale) })}
              </div>
            </div>
          )}

          {/* on a card wider than 358px the gap grows faster than the rest (15% of the extra width), lifting the traffic
              into the room a taller card leaves under its header */}
          <div
            className={`@container/row flex gap-2 ${compact ? "" : "mt-[clamp(4px,calc(4px_+_(100cqw_-_358px)_*_0.15),40px)] lg:mt-1"}`}
          >
            <Pill
              icon={Clock}
              label={t("home.left")}
              value={isUnlimited(sub) ? t("home.noExpiry") : t(`home.${left.unit}`, { count: left.count })}
              short={isUnlimited(sub) || left.unit === "days" ? undefined : t(`home.${left.unit}Short`, { count: left.count })}
              tone={TEXT_TONE[daysTone]}
            />
            {!compact && (
              <Pill
                icon={Smartphone}
                label={t("home.devices")}
                value={
                  devicesUsed === undefined
                    ? t("home.devicesUpTo", { limit: deviceLimit })
                    : t("home.devicesOf", { used: devicesUsed, limit: deviceLimit })
                }
              />
          )}
          </div>
          {children}
        </div>

        {notice && !noticeApart && (
          <div className="relative flex items-center gap-2 bg-black/45 px-[18px] py-2.5">
            <span className={`size-2 shrink-0 rounded-full ${DOT_TONE[alert ?? "ok"]}`} />
            <div className="flex min-w-0 flex-col">
              <NoticeTitle sub={sub} notice={notice} left={left} channel={channel} date={date} tone={TEXT_TONE[alert ?? "ok"]} />
              {hint && <NoticeHint hint={hint} hold={holdHint} trial={sub.is_trial} date={hintDate(sub, date, locale, now)} />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// the panel counts the grace's own traffic from zero: against the plan's limit it would read as almost untouched
function withoutGraceUsage(sub: OwnSubscription, now: Date): OwnSubscription {
  return inGrace(sub, now) ? { ...sub, used_traffic: null } : sub;
}

function hintDate(sub: OwnSubscription, date: string, locale: string, now: Date): string {
  return inGrace(sub, now) ? formatDate(sub.grace_until!, locale) : date;
}

/** The card's strip on its own, under the slider, for the selected card. */
export function NoticeBar({ sub: given, to }: { sub: OwnSubscription; /** where a tap renews it */ to?: string }) {
  const { i18n } = useTranslation();
  const [now] = useState(() => new Date());
  const sub = withoutGraceUsage(given, now);
  const notice = cardNotice(sub, now);
  const channel = usePausedChannel(sub);
  const holdHint = useHoldHint(sub);
  const alert = isSwitchedOff(notice) ? null : cardAlert(sub, now);
  const hint = notice && noticeHint(sub, notice, channel, now);
  const left = timeLeft(sub.expire_at, now);
  const date = formatDate(sub.expire_at, i18n.language);

  if (!notice) return null;
  // a disabled or deleted one has nothing to renew: no link
  const link = alert ? to : undefined;
  const className = `flex min-h-16 items-center gap-2.5 rounded-full glass-panel px-6 py-2 ${RING_TONE[alert ?? "ok"]}`;
  const content = (
    <>
      <span className={`size-2 shrink-0 rounded-full ${DOT_TONE[alert ?? "ok"]}`} />
      <div className="flex min-w-0 flex-col">
        <NoticeTitle sub={sub} notice={notice} left={left} channel={channel} date={date} tone={TEXT_TONE[alert ?? "ok"]} />
        {hint && <NoticeHint hint={hint} hold={holdHint} trial={sub.is_trial} date={hintDate(sub, date, i18n.language, now)} />}
      </div>
      {(link || channel) && <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />}
    </>
  );

  if (channel) {
    return (
      <button
        type="button"
        onClick={() => openExternal(channel)}
        className={`relative w-full text-left ${className} transition-colors hover:bg-tint/[0.06]`}
      >
        <Ripple />
        {content}
      </button>
    );
  }
  return link ? (
    <Link to={link} className={`relative ${className} transition-colors hover:bg-tint/[0.06]`}>
      <Ripple />
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

/**
 * short: the value abbreviated ("23 ч"), shown instead while the full one would overflow or cut the word off. Its cqw
 * are the pill row's (@container/row: 322px on a 358px card), not the card's.
 */
/** The short text when the full one doesn't fit on one line: checked before paint, a resize or a new text tries
 *  the full one again. */
function useAbbreviated(ref: RefObject<HTMLElement | null>, value: string, short?: string): boolean {
  const [abbreviated, setAbbreviated] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !short) return;
    const observer = new ResizeObserver(() => setAbbreviated(false));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, short, value]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !short || abbreviated) return;
    const cut = (node: Element) => node.scrollWidth > node.clientWidth;
    if (cut(el) || [...el.children].some(cut)) setAbbreviated(true);
  }, [ref, abbreviated, short, value]);
  return abbreviated && short !== undefined;
}

/** The strip's second line: a pause's reason wraps, read whole; the rest give way to a short form */
function NoticeHint({ hint, hold, trial, date }: {
  hint: string;
  /** a pause's reason and comment, in place of the disabled one's words */
  hold: string | null;
  trial: boolean;
  date: string;
}) {
  if (hint === "disabled" && hold) return <span className="text-xs text-muted-foreground">{hold}</span>;
  return <FittedHint hint={hint} trial={trial} date={date} />;
}

/** A long one gives way to its short form ("Renew to regain access") */
function FittedHint({ hint, trial, date }: { hint: string; trial: boolean; date: string }) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLSpanElement>(null);
  const key = `home.noticeHint.${hint}${trial && hint !== "disabled" ? "Trial" : ""}`;
  const text = t(key as ParseKeys, { date });
  const short = i18n.exists(`${key}Short`) ? t(`${key}Short` as ParseKeys, { date }) : undefined;
  const abbreviated = useAbbreviated(ref, text, short);
  return (
    <span ref={ref} className="truncate text-xs text-muted-foreground">
      {abbreviated ? short : text}
    </span>
  );
}

function Pill({
  icon: Icon,
  label,
  value,
  short,
  tone = "",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  short?: string;
  tone?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const abbreviated = useAbbreviated(ref, value, short);
  return (
    <span
      ref={ref}
      className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-full bg-black/[0.22] px-[clamp(12px,3.7cqw,18px)] py-[clamp(6px,1.9cqw,9px)] text-[length:clamp(12px,3.7cqw,16px)] lg:px-3 lg:py-1.5 lg:text-xs"
    >
      <Icon className="size-[clamp(14px,4.35cqw,19px)] shrink-0 text-muted-foreground lg:size-3.5 @min-[290px]/row:hidden" />
      <span className="hidden truncate text-muted-foreground @min-[290px]/row:block">{label}</span>
      <span className={`shrink-0 font-bold ${tone}`}>{abbreviated && short ? short : value}</span>
    </span>
  );
}
