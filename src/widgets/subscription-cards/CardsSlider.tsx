import { useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Plus, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useDevicesQuery, type OwnSubscription } from "@entities/subscription/api";
import { readStorage, writeStorage } from "@shared/lib/safe-storage";
import { Ripple } from "@shared/ui/Ripple";
import { SubscriptionCard } from "@widgets/subscription-cards/SubscriptionCard";

import { CARD_ASPECT_SHORT } from "./card-aspect";

interface CardsSliderProps {
  subscriptions: OwnSubscription[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  /** the only subscription a user can have: nothing to swipe to, no "buy" slide, no dots */
  single?: boolean;
  canBuy: boolean;
  onBuy: () => void;
  onBuyInView: (inView: boolean) => void;
}

// below lg a slide is the page's full width, the dots say there are more (a gap as wide as the gutter keeps the next
// one out of view); desktop: three across, more scroll sideways
const SLIDE = "w-full shrink-0 snap-center lg:w-[calc((100%-2.5rem)/3)]";

// every card counts its own devices; the selected one shares the query with the devices list
function SlideCard({
  sub,
  noticeApart,
  selected,
}: {
  sub: OwnSubscription;
  noticeApart?: boolean;
  selected?: boolean;
}) {
  const devices = useDevicesQuery(sub.id);
  return (
    <SubscriptionCard
      sub={sub}
      devicesUsed={devices.data?.total}
      noticeApart={noticeApart}
      selected={selected}
    />
  );
}

// "auto" glides by the track's CSS scroll-behavior: WebKit may not commit a mandatory snap after a JS "smooth" scroll
function scrollToSlide(track: HTMLElement, index: number, behavior: ScrollBehavior = "auto") {
  const slide = track.children[index] as HTMLElement | undefined;
  if (slide) track.scrollTo({ left: slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2, behavior });
}

/** Desktop: a plain mouse can't scroll the track sideways. Hidden while there is nothing on its side. 28px, 10px out:
 * as far as the page's scrollbar allows, and only over the card's own padding, clear of its figures. */
function ScrollArrow({ side, shown, onClick }: { side: "left" | "right"; shown: boolean; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      disabled={!shown}
      onClick={onClick}
      className={`absolute top-1/2 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full glass-dialog transition hover:text-primary max-lg:hidden ${
        side === "left" ? "-left-2.5" : "-right-2.5"
      } ${shown ? "" : "pointer-events-none opacity-0"}`}
    >
      <Icon className="size-4" />
      <Ripple />
    </button>
  );
}

const SWIPE_HINT_KEY = "cabinet_swipe_hint";

/** Swipeable cards; the last slide buys a new subscription. */
export function CardsSlider({
  subscriptions,
  selectedId,
  onSelect,
  single = false,
  canBuy,
  onBuy,
  onBuyInView,
}: CardsSliderProps) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  // includes the buy slide; selectedId never points at it
  const [visible, setVisible] = useState(() =>
    Math.max(
      0,
      subscriptions.findIndex((s) => s.id === selectedId),
    ),
  );
  // the slide the track came to rest on: the page under the slider follows it, the dots follow `visible`
  const [settled, setSettled] = useState(visible);
  const buyInView = !single && settled === subscriptions.length;
  useEffect(() => onBuyInView(buyInView), [buyInView, onBuyInView]);
  const ids = subscriptions.map((s) => s.id).join(",");
  // a dot's target while the track glides there: the slides it passes on the way don't count
  const targetRef = useRef<number | null>(null);
  // what's in view, picked once the track stops: re-rendering the page mid-swipe cuts iOS's snap short
  const pendingRef = useRef<number | null>(null);

  // the observer and the list-change scroll read the latest props without re-subscribing
  const latest = useRef({ subscriptions, selectedId, onSelect });
  useEffect(() => {
    latest.current = { subscriptions, selectedId, onSelect };
  });

  // the list changed (bought, deleted): keep the selected card in view.
  // Declared before the observer so it scrolls before the observer reports what's visible.
  useEffect(() => {
    const { subscriptions, selectedId } = latest.current;
    const index = subscriptions.findIndex((s) => s.id === selectedId);
    if (trackRef.current && index >= 0) scrollToSlide(trackRef.current, index, "instant");
  }, [ids]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // desktop shows the cards side by side: a click picks one, not what scrolled into view
        if (matchMedia("(min-width: 64rem)").matches) return;
        for (const entry of entries) {
          // the observer also fires for the slide dropping below the threshold, still intersecting
          if (entry.intersectionRatio < 0.6) continue;
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (targetRef.current !== null && index !== targetRef.current) continue;
          targetRef.current = null;
          setVisible(index);
          pendingRef.current = index;
        }
      },
      { root: track, threshold: 0.6 },
    );
    for (const slide of track.children) observer.observe(slide);

    let touching = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      // the glide stopped short (a swipe took over, or the end came first): what's in view counts again
      targetRef.current = null;
      const index = pendingRef.current;
      pendingRef.current = null;
      if (index === null) return;
      setSettled(index);
      const { subscriptions, onSelect } = latest.current;
      if (index < subscriptions.length) onSelect(subscriptions[index].id);
    };
    // iOS before 26.2 has no scrollend: a pause in scrolling with the finger lifted stands in for it
    const native = "onscrollend" in window;
    const wait = () => {
      clearTimeout(timer);
      if (!touching) timer = setTimeout(settle, 120);
    };
    const release = () => (targetRef.current = null);
    const press = () => {
      touching = true;
      clearTimeout(timer);
    };
    const lift = () => {
      touching = false;
      if (!native) wait();
    };
    track.addEventListener(native ? "scrollend" : "scroll", native ? settle : wait, { passive: true });
    track.addEventListener("pointerdown", release);
    track.addEventListener("touchstart", press, { passive: true });
    track.addEventListener("touchend", lift);
    track.addEventListener("touchcancel", lift);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      track.removeEventListener(native ? "scrollend" : "scroll", native ? settle : wait);
      track.removeEventListener("pointerdown", release);
      track.removeEventListener("touchstart", press);
      track.removeEventListener("touchend", lift);
      track.removeEventListener("touchcancel", lift);
    };
  }, [ids]);

  const [canScroll, setCanScroll] = useState({ left: false, right: false });
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () => {
      // 1px: scrollLeft is fractional on scaled displays
      const left = track.scrollLeft > 1;
      const right = track.scrollLeft < track.scrollWidth - track.clientWidth - 1;
      setCanScroll((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(track);
    track.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", update);
    };
  }, [ids]);

  const scrollByCard = (direction: 1 | -1) => {
    const track = trackRef.current;
    const [first, second] = (track?.children ?? []) as unknown as HTMLElement[];
    if (track && second) track.scrollBy({ left: direction * (second.offsetLeft - first.offsetLeft) });
  };

  // the first visit on a phone with two cards or more: the slides peek left and back once, to show the next one is a
  // swipe away (with one card it would only show the buy slide)
  useEffect(() => {
    const track = trackRef.current;
    if (!track || latest.current.subscriptions.length < 2 || reduced || readStorage(SWIPE_HINT_KEY) || matchMedia("(min-width: 64rem)").matches) return;
    const timer = setTimeout(() => {
      writeStorage(SWIPE_HINT_KEY, "1");
      for (const slide of track.children)
        slide.animate(
          [
            { transform: "translateX(0)", easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
            { transform: "translateX(-45%)", offset: 0.3 },
            { transform: "translateX(-45%)", offset: 0.45, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
            { transform: "translateX(0)" },
          ],
          { duration: 1800 },
        );
    }, 700);
    // a touch before the hint means the swipe is already known
    const skip = () => {
      clearTimeout(timer);
      writeStorage(SWIPE_HINT_KEY, "1");
    };
    track.addEventListener("pointerdown", skip, { once: true });
    return () => {
      clearTimeout(timer);
      track.removeEventListener("pointerdown", skip);
    };
  }, [reduced, ids]);

  return (
    <div>
      <div className="@container relative">
        <div
          ref={trackRef}
          className="relative -mx-4 flex snap-x snap-mandatory scroll-smooth gap-4 overflow-x-auto px-4 py-0.5 motion-reduce:scroll-auto [scrollbar-width:none] lg:-mx-2.5 lg:-my-2.5 lg:gap-5 lg:p-2.5 [&::-webkit-scrollbar]:hidden"
        >
          {/* the slides stretch to the tallest card, the cards and the buy slide fill them; strips stand apart (NoticeBar) */}
          {subscriptions.map((sub, index) => (
            // alone, the slide fills the track at every width: on desktop it's the half beside the tiles
            <div key={sub.id} data-index={index} className={single ? "w-full shrink-0" : SLIDE}>
              <button
                type="button"
                onClick={() => {
                  onSelect(sub.id);
                  setVisible(index);
                  setSettled(index);
                  if (trackRef.current) scrollToSlide(trackRef.current, index);
                }}
                // alone, the card takes the "buy" slide's height itself
                className={`relative block ${single ? CARD_ASPECT_SHORT : "h-full"} w-full rounded-subscription text-left transition-opacity ${
                  sub.id === selectedId ? "" : "opacity-55 hover:opacity-90"
                }`}
              >
                <SlideCard sub={sub} noticeApart selected={sub.id === selectedId} />
                <Ripple />
              </button>
            </div>
          ))}
          {!single && (
            <div data-index={subscriptions.length} className={SLIDE}>
              <button
                type="button"
                disabled={!canBuy}
                onClick={onBuy}
                className={`relative flex ${CARD_ASPECT_SHORT} h-full w-full flex-col items-center justify-center gap-1.5 rounded-subscription border-[1.5px] border-dashed border-white/20 text-sm text-muted-foreground transition-colors hover:bg-white/[0.03] disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {canBuy ? <Plus className="size-8 stroke-[1.5] text-primary" /> : <TriangleAlert className="size-6 stroke-[1.5]" />}
                {canBuy ? t("home.buy") : t("home.limitReached")}
                <Ripple />
              </button>
            </div>
          )}
        </div>

        <ScrollArrow side="left" shown={canScroll.left} onClick={() => scrollByCard(-1)} />
        <ScrollArrow side="right" shown={canScroll.right} onClick={() => scrollByCard(1)} />

        {/* 24px tap targets around 4px dots, centred in the card's bottom padding under the pills (the track's 2px, the
            border, half of SubscriptionCard's padding, the same cqw: on a phone the wrapper is the card's width); over the
            header they covered a long plan name. The row lets taps through to the card around them */}
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-[calc(3px+clamp(16px,4.5cqw,24px)/2-12px)] flex justify-center lg:hidden ${single ? "hidden" : ""}`}
        >
          {[...subscriptions, null].map((sub, index) => (
            <button
              key={sub?.id ?? "buy"}
              type="button"
              onClick={() => {
                // the card is picked once the glide stops, like after a swipe
                setVisible(index);
                targetRef.current = index;
                pendingRef.current = index;
                if (trackRef.current) scrollToSlide(trackRef.current, index);
              }}
              className="pointer-events-auto flex h-6 min-w-6 items-center justify-center px-[3px]"
            >
              <span
                className={`block h-1 rounded-full transition-all ${index === visible ? "w-[18px] bg-primary" : "w-1 bg-foreground/20"}`}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
