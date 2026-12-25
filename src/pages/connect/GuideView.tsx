import { CloudOff, House, Laptop, Monitor, Smartphone, Tablet, Terminal, Tv, Unplug, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import type { ConnectApp, ConnectGuide, PlatformId } from "@entities/connect-guide/api";
import { chooseApp, detectPlatform, guideSteps, pickText } from "@entities/connect-guide/lib";
import type { OwnSubscription } from "@entities/subscription/api";
import { readStorage, writeStorage } from "@shared/lib/safe-storage";
import { haptic } from "@shared/telegram";
import { Button } from "@shared/ui/Button";
import { CopyLinkField } from "@shared/ui/CopyLinkField";
import { Hero } from "@shared/ui/Hero";
import { AndroidIcon, AppleIcon, DevicesIcon, LinuxIcon, TvIcon, WindowsIcon } from "@shared/ui/PlatformIcons";
import { StepTransition } from "@shared/ui/StepTransition";
import { PulseButton } from "@shared/ui/PulseButton";
import { Ripple } from "@shared/ui/Ripple";
import { useHideNav } from "@widgets/app-shell/nav-items";
import { PageHeader } from "@widgets/page-header/PageHeader";

import { AppLine, AppPicker, AppRow } from "./AppPicker";
import { HeroArt } from "./HeroArt";
import { ProgressBar, StepList } from "./StepProgress";
import { StepCard, StepScreen } from "./StepScreen";

const appKey = (platform: PlatformId) => `cabinet_connect_app_${platform}`;

type Stage = "start" | "device" | "steps" | "apps" | "all";

const PLATFORM_MARKS: { id: PlatformId; mark: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: "ios", mark: AppleIcon },
  { id: "android", mark: AndroidIcon },
  { id: "macos", mark: AppleIcon },
  { id: "windows", mark: WindowsIcon },
  { id: "androidtv", mark: TvIcon },
  { id: "appletv", mark: TvIcon },
  { id: "linux", mark: LinuxIcon },
];
const MAIN_PLATFORMS: PlatformId[] = ["ios", "android", "macos", "windows"];

/** The full label while it fits on one line, the short one once it would wrap (a phone, beside the button's icon). */
function FitLabel({ full, short }: { full: string; short: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shortened, setShortened] = useState(false);
  // the button's resize tries the full one again (not the label's: its width follows the text); the check below,
  // before paint, falls back if it's cut
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const observer = new ResizeObserver(() => setShortened(false));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!shortened && el && el.scrollWidth > el.clientWidth) setShortened(true);
  }, [shortened, full]);
  // the short one may still wrap on the narrowest phones: no truncate on it
  return (
    <span ref={ref} className={shortened ? "min-w-0" : "min-w-0 truncate"}>
      {shortened ? short : full}
    </span>
  );
}

function PlatformMark({ platform }: { platform: PlatformId }) {
  const Mark = PLATFORM_MARKS.find((p) => p.id === platform)?.mark;
  return Mark ? <Mark className="size-5" /> : null;
}

// what a person picks; iPhone and iPad share the catalog's one iOS section
type DeviceKey = "iphone" | "ipad" | "android" | "windows" | "mac" | "androidtv" | "appletv" | "linux";
/** The device to highlight: the browser's platform, an iPad told from an iPhone the way detectPlatform does. */
function detectDevice(): DeviceKey | null {
  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
  if (platform !== "ios") return DEVICES.find((d) => d.platform === platform)?.key ?? null;
  return /ipad|macintosh/i.test(navigator.userAgent) ? "ipad" : "iphone";
}

const DEVICES: { key: DeviceKey; platform: PlatformId; icon: LucideIcon }[] = [
  { key: "iphone", platform: "ios", icon: Smartphone },
  { key: "ipad", platform: "ios", icon: Tablet },
  { key: "android", platform: "android", icon: Smartphone },
  { key: "windows", platform: "windows", icon: Monitor },
  { key: "mac", platform: "macos", icon: Laptop },
  { key: "androidtv", platform: "androidtv", icon: Tv },
  { key: "appletv", platform: "appletv", icon: Tv },
  { key: "linux", platform: "linux", icon: Terminal },
];

function PlatformTile({
  mark: Mark,
  title,
  hint,
  onClick,
}: {
  mark: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      // an odd one out on a phone takes the whole last row; three to a row on desktop, it stays one
      className="relative flex flex-col gap-4 rounded-card glass-panel p-5 text-left transition-colors last:odd:col-span-2 hover:bg-tint/[0.06] lg:p-4 lg:last:odd:col-span-1"
    >
      <Ripple />
      <span className="flex size-11 items-center justify-center rounded-full bg-accent text-primary">
        <Mark className="size-6" strokeWidth={1.67} />
      </span>
      <span className="flex flex-col leading-snug">
        <span className="text-base font-bold">{title}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

/** The connect screen, a wizard: the detected device or a pick, then the guide's own steps one by one. */
export function GuideView({ guide, subscription }: { guide: ConnectGuide; subscription: OwnSubscription }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [detected] = useState(detectDevice);
  const devices = DEVICES.filter((d) => guide.platforms.some((p) => p.id === d.platform));
  const here = devices.find((d) => d.key === detected);
  const [stage, setStage] = useState<Stage>(here ? "start" : "device");
  const [picked, setAt] = useState(0);
  const [platformId, setPlatformId] = useState<PlatformId | null>(null);
  // set up from the start screen, on the device in hand: no link or QR to carry it over to another
  const [onThisDevice, setOnThisDevice] = useState(false);
  const [appIds, setAppIds] = useState<Partial<Record<PlatformId, string>>>({});
  const platform = guide.platforms.find((p) => p.id === platformId);
  const app = platform && chooseApp(platform, appIds[platform.id] ?? readStorage(appKey(platform.id)));
  const steps = app
    ? guideSteps(
        app.steps,
        {
          title: { [i18n.language]: t("connect.addTitle") },
          // another device: the step screen has its own hint beside the code, the whole guide has no code to speak of
          body: onThisDevice ? { [i18n.language]: t("connect.addManually", { app: app.name }) } : null,
          icon: "plus",
          buttons: [{ kind: "copy_link", label: {} }],
        },
        {
          title: { [i18n.language]: t("connect.doneTitle") },
          body: { [i18n.language]: t("connect.doneHint", { app: app.name }) },
          icon: "power",
          buttons: [],
        },
      )
    : [];
  // a refetched guide can come back shorter than the step it was left on
  const at = Math.max(0, Math.min(picked, steps.length - 1));
  const [showAll, setShowAll] = useState(false);
  const platforms = PLATFORM_MARKS.filter((p) => guide.platforms.some((g) => g.id === p.id));
  const picking = stage === "start" || stage === "device";
  const go = (next: Stage) => {
    haptic();
    setStage(next);
  };
  const open = (index: number) => {
    setAt(index);
    go("steps");
  };
  const setUp = (id: PlatformId, thisDevice: boolean) => {
    setPlatformId(id);
    setOnThisDevice(thisDevice);
    open(0);
  };
  // the header's back walks the steps; from the first screen it leaves for home
  const leaves = stage === "start" || (stage === "device" && !here);
  const onBack = useCallback(() => {
    haptic();
    if (stage === "apps" || stage === "all") setStage("steps");
    else if (stage === "steps" && at > 0) setAt(at - 1);
    else setStage(stage === "steps" && !onThisDevice ? "device" : "start");
  }, [stage, at, onThisDevice]);
  const header = <PageHeader title={t("connect.title")} backTo="/" onBack={leaves ? undefined : onBack} />;
  useHideNav(!picking && app !== undefined);
  // a long step leaves the page scrolled (a phone's window, the frame on a computer): the next one starts from its top
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const main = top.current?.closest("main");
    if (main) main.scrollTop = 0;
  }, [stage, at]);

  if (stage === "start" && here) {
    return (
      <StepTransition stepKey={stage}>
        {header}
        <Hero
          title={t("connect.setupOn", { device: t(`connect.devices.${here.key}`) })}
          hint={t("connect.setupHint")}
          art={<HeroArt icon={Unplug} />}
        >
          <PulseButton
            onClick={() => setUp(here.platform, true)}
          >
            {/* this device's platform logo, as the "other device" list shows it: Apple's for an iPhone or a Mac */}
            <PlatformMark platform={here.platform} />
            <FitLabel full={t("connect.startHere")} short={t("connect.startHereShort")} />
          </PulseButton>
          <Button variant="glass" size="lg" onClick={() => go("device")}>
            <DevicesIcon className="size-5" />
            {t("connect.otherDevice")}
          </Button>
        </Hero>
      </StepTransition>
    );
  }

  if (!picking && platform && !app) {
    // a platform the catalog lists with no app in it: nothing to install, say so instead of a dead end
    return (
      <StepTransition stepKey="unavailable">
        {header}
        <Hero
          title={t("connect.unavailableTitle")}
          hint={t("connect.unavailableHint", { platform: t(`connect.platforms.${platform.id}`) })}
          art={<HeroArt icon={CloudOff} />}
        >
          <Button variant="glassSolid" size="lg" onClick={() => go("device")}>
            <DevicesIcon className="size-5" />
            {t("connect.pickOther")}
          </Button>
          <Button variant="glass" size="lg" onClick={() => void navigate("/")}>
            <House className="size-5" />
            {t("common.home")}
          </Button>
        </Hero>
      </StepTransition>
    );
  }

  if (!picking && platform && app) {
    const last = at === steps.length - 1;
    const choice = platform.apps.length > 1;
    const pickApp = ({ id }: ConnectApp) => {
      setAppIds((prev) => ({ ...prev, [platform.id]: id }));
      writeStorage(appKey(platform.id), id);
      open(0);
    };
    return (
      <StepTransition stepKey="guide">
        {header}
        {/* a phone's screen under the header (72px), over main's bottom padding without the nav's room */}
        <div
          ref={top}
          className="flex min-h-[calc(var(--tg-viewport-stable-height,100dvh)-72px-var(--safe-top)-max(var(--safe-bottom),16px))] flex-col gap-6 lg:min-h-0"
        >
          {stage === "steps" && (
            <ProgressBar at={at} total={steps.length}>
              {choice && <AppLine app={app} onChange={() => go("apps")} />}
            </ProgressBar>
          )}
          <div className="flex flex-1 gap-5">
            {/* a computer: the app and the steps beside the current one */}
            <div className="hidden min-w-0 flex-1 flex-col gap-5 lg:flex">
              {choice && <AppRow app={app} onChange={() => go("apps")} />}
              <StepList
                caption={t("connect.setupOn", { device: onThisDevice && here ? t(`connect.devices.${here.key}`) : t(`connect.platforms.${platform.id}`) })}
                titles={steps.map(({ step }) => pickText(step.title, i18n.language))}
                at={at}
                onPick={open}
              />
            </div>
            <StepTransition
              stepKey={`${app.id}-${stage}`}
              className="flex min-w-0 flex-1 flex-col gap-6 lg:min-h-[640px] lg:flex-[1.4] lg:rounded-card lg:glass-panel lg:p-7"
            >
              {stage === "apps" ? (
                <AppPicker apps={platform.apps} current={app.id} onPick={pickApp} />
              ) : stage === "all" ? (
                <>
                  <h2 className="px-3 text-center text-xl font-bold tracking-tight">{app.name}</h2>
                  <div className="flex flex-col gap-3">
                    {steps.map((step, i) => (
                      <StepCard key={i} step={step} subscription={subscription} here={onThisDevice} />
                    ))}
                  </div>
                </>
              ) : (
                <StepScreen
                  step={steps[at]}
                  at={at}
                  app={app}
                  subscription={subscription}
                  here={onThisDevice}
                  tv={platform.id === "androidtv" || platform.id === "appletv"}
                  last={last}
                  onNext={() => (last ? void navigate("/") : open(at + 1))}
                  onOtherDevice={() => go("device")}
                  onShowAll={() => go("all")}
                />
              )}
            </StepTransition>
          </div>
        </div>
      </StepTransition>
    );
  }

  // A TV-only or Linux-only guide would otherwise start with an empty grid.
  const main = platforms.filter((p) => MAIN_PLATFORMS.includes(p.id));
  const shown = showAll || !main.length ? platforms : main;
  const hidden = platforms.length - shown.length;
  return (
    <StepTransition stepKey={stage}>
      {header}
      <Hero
        title={t("connect.otherTitle")}
        hint={t("connect.otherHint")}
        art={
          <div className="flex w-full flex-1 flex-col justify-center gap-5">
            <div className="grid grid-cols-2 gap-5 lg:grid-cols-3">
              {shown.map(({ id, mark }) => (
                <PlatformTile
                  key={id}
                  mark={mark}
                  title={t(`connect.platforms.${id}`)}
                  hint={t(`connect.platformHints.${id}`)}
                  onClick={() => setUp(id, false)}
                />
              ))}
            </div>
            {hidden > 0 && (
              <Button variant="glass" size="lg" onClick={() => setShowAll(true)}>
                {t("connect.morePlatforms")}
              </Button>
            )}
          </div>
        }
      >
        <CopyLinkField url={subscription.url} />
      </Hero>
    </StepTransition>
  );
}
