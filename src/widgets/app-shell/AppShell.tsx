import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useOutlet } from "react-router";

import { pushApi } from "@entities/notification/api";
import { useMeQuery } from "@entities/session/api";
import { endSession } from "@features/auth/logout";
import { LegalReacceptanceGate } from "@features/legal-reacceptance/LegalReacceptanceGate";
import { RequiredEmailGate } from "@features/link-identity/RequiredEmailGate";
import { clearAccessToken } from "@shared/api/tokens";
import { isSupportedLanguage } from "@shared/i18n";
import type { INTRO_STATE } from "@shared/lib/intro";
import { EASE_SOFT, FADE_IN, FADE_OUT } from "@shared/lib/motion";
import { healPushSubscription, onServiceWorkerMessage, registerServiceWorker } from "@shared/lib/push";
import { useSidebarCollapsed } from "@shared/lib/sidebar-collapse";
import { isMiniApp } from "@shared/telegram";
import { Spinner } from "@shared/ui/Spinner";
import { BottomNav } from "@widgets/app-shell/BottomNav";
import { NavHiddenContext } from "@widgets/app-shell/nav-items";
import { Sidebar } from "@widgets/app-shell/Sidebar";
import { SignOutContext } from "@widgets/app-shell/sign-out";
import { HeaderActions } from "@widgets/header-actions/HeaderActions";
import { HeaderSlotContext } from "@widgets/page-header/header-slot";
import { PromoLinkGate } from "@widgets/promo/PromoLinkGate";
import { SnowDriftLayer } from "@widgets/snowfall/Snowfall";
import { useSupportFromLink } from "@widgets/support/use-support";

// The panel's AnimatedOutlet: a fade keyed by the first path segment, so /profile → /profile/payments doesn't
// fade the section; useOutlet() keeps the exiting page rendering its own route while it fades out, though
// useLocation() there already reads the next URL.
function AnimatedOutlet({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const outlet = useOutlet();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={pathname.split("/")[1]}
        className={className}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: FADE_IN }}
        exit={{ opacity: 0, transition: FADE_OUT }}
      >
        <Suspense fallback={<Spinner size="page" />}>{outlet}</Suspense>
      </motion.div>
    </AnimatePresence>
  );
}

// A CSS-hidden sidebar still requests the document list on a phone.
function DesktopSidebar() {
  const [desktop] = useState(() => window.matchMedia("(min-width: 64rem)"));
  const [visible, setVisible] = useState(desktop.matches);
  useEffect(() => {
    const sync = () => setVisible(desktop.matches);
    desktop.addEventListener("change", sync);
    sync();
    return () => desktop.removeEventListener("change", sync);
  }, [desktop]);
  return visible ? <Sidebar /> : null;
}

export function AppShell() {
  const location = useLocation();
  const queryClient = useQueryClient();
  // home lays its own two columns across the whole frame
  const wide = location.pathname === "/";
  const [navHidden, setNavHidden] = useState(false);
  const isIntro = (location.state as typeof INTRO_STATE | null)?.intro === true;
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [leaving, setLeaving] = useState(false);
  const sidebarCollapsed = useSidebarCollapsed();
  const { i18n } = useTranslation();
  const me = useMeQuery().data;
  // the site review account is made in the dashboard, its language a placeholder: the reviewer's browser decides
  const accountLanguage = me?.is_review_account ? undefined : me?.language;
  // the account's language, the bot's too, over this device's guess (a Mac's Telegram reports the system's)
  useEffect(() => {
    if (isSupportedLanguage(accountLanguage ?? null) && accountLanguage !== i18n.language) {
      void i18n.changeLanguage(accountLanguage);
    }
  }, [accountLanguage, i18n]);
  // once after sign-in: the worker, then a quiet re-subscribe of an allowed device; best-effort
  useEffect(() => {
    if (isMiniApp()) return;
    registerServiceWorker();
    healPushSubscription(pushApi).catch(() => undefined);
  }, []);
  const navigate = useNavigate();
  const supportFromLink = useSupportFromLink();
  // a push notification clicked while the cabinet is already open (the panel's DashboardLayout)
  useEffect(
    () =>
      onServiceWorkerMessage((message) => {
        if (message.type !== "navigate") return;
        const url = new URL(message.url, window.location.origin);
        if (url.origin === window.location.origin) navigate(url.pathname + url.search);
      }),
    [navigate],
  );
  const signOut = () => {
    if (!leaving) void endSession().then(() => setLeaving(true));
  };
  // the token goes only once the fade-out ends: RequireAuth would cut it short, and nothing mid-fade hits a 401
  const onLeft = () => {
    clearAccessToken();
    queryClient.clear();
  };
  return (
    <SignOutContext.Provider value={signOut}>
    <motion.div
      data-app-shell
      // a collapsed sidebar gives its 176px (w-62 - 72px) back by narrowing the shell, not widening the frame, on
      // the sidebar's own timing (the panel's DashboardShell)
      className={`min-h-[var(--tg-viewport-stable-height,100dvh)] transition-[max-width] duration-200 ease-out lg:mx-auto lg:flex lg:h-dvh lg:max-w-[min(1280px,100%)] ${
        sidebarCollapsed ? "xl:max-w-[calc(min(1280px,100%)-11rem)]" : ""
      }`}
      initial={isIntro ? { opacity: 0 } : false}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={leaving ? { duration: 0.3, ease: "easeIn" } : { duration: 0.35, ease: "easeOut" }}
      onAnimationComplete={() => leaving && onLeft()}
    >
      <DesktopSidebar />
      {/* desktop: a screen-tall glass frame that scrolls inside, as the panel's DashboardLayout; a phone scrolls the page */}
      <motion.div
        data-app-frame
        initial={isIntro ? { opacity: 0, y: 14 } : false}
        animate={leaving ? { opacity: 0, y: 14 } : { opacity: 1, y: 0 }}
        transition={leaving ? { duration: 0.25, ease: "easeIn" } : { delay: 0.1, duration: 0.4, ease: EASE_SOFT }}
        className="min-w-0 lg:my-3 lg:mr-3 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-hidden lg:rounded-[32px] lg:border lg:border-glass-border lg:transition-[border-color] lg:duration-150 lg:has-[[data-dialog]]:border-tint/[0.04] lg:bg-surface/50 lg:shadow-2xl lg:backdrop-blur-[28px] lg:backdrop-saturate-150">
        {/* the panel's Header: across the frame and outside its scroller on desktop; pages put their title in the
            slot (HeaderSlot), the actions stay; a phone scrolls it away with the page */}
        <header className="mx-auto flex min-h-9 w-full max-w-[560px] min-w-0 items-center gap-3 px-4 pb-5 pt-[calc(var(--safe-top)+16px)] lg:max-w-none lg:shrink-0 lg:p-5">
          {/* desktop: one 48px glass capsule across the frame, 36px items 6px in, as the panel's Header */}
          <div className="flex min-w-0 flex-1 items-center gap-3 lg:glass-panel lg:h-12 lg:rounded-full lg:p-1.5">
            <div ref={setHeaderSlot} className="flex min-w-0 flex-1 items-center gap-2 lg:gap-2.5" />
            <HeaderActions />
          </div>
        </header>
        {/* the scrollbar is always there (overflow-y: scroll, not scrollbar-gutter: Safari reserves the native width for an
            empty gutter) and its width (--scrollbar-size) comes out of the right padding: 20px either side. No sideways
            scroll: Firefox's 11px thin scrollbar leaves 9px, less than the cards slider's 10px bleed */}
        <main
          className={`mx-auto w-full max-w-[560px] min-w-0 px-4 ${navHidden ? "pb-[max(var(--safe-bottom),16px)]" : "pb-[calc(max(var(--safe-bottom),16px)+80px)]"} lg:max-w-none lg:flex-1 lg:overflow-x-hidden lg:overflow-y-scroll lg:pl-5 lg:pr-[calc(1.25rem-var(--scrollbar-size))] lg:pt-0 lg:pb-5 ${wide ? "lg:flex lg:flex-col" : ""}`}
        >
          <HeaderSlotContext.Provider value={headerSlot}>
            <NavHiddenContext.Provider value={setNavHidden}>
              <AnimatedOutlet className={wide ? "lg:flex lg:flex-1 lg:flex-col" : undefined} />
            </NavHiddenContext.Provider>
          </HeaderSlotContext.Provider>
        </main>
        {/* dialogs portal here, beside the scroller, not in it: the frame's backdrop-blur makes it their fixed box,
            so a dialog covers the frame and centers on it however far the page is scrolled */}
        <SnowDriftLayer />
        <div id="dialog-root" />
      </motion.div>
      <BottomNav hidden={navHidden} />
      <LegalReacceptanceGate />
      <RequiredEmailGate />
      <PromoLinkGate />
      {supportFromLink}
    </motion.div>
    </SignOutContext.Provider>
  );
}
