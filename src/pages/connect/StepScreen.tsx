import {
  ArrowRight,
  Check,
  CircleCheck,
  CircleFadingPlus,
  CloudUpload,
  Copy,
  ExternalLink,
  Globe,
  Info,
  Link2,
  ListChecks,
  Plus,
  Power,
  QrCode as QrIcon,
  Settings,
  Shield,
  Tv,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ConnectApp, StepIcon } from "@entities/connect-guide/api";
import { buildDeepLink, encodeHop, pickText, type DeepLinkButton, type ExternalButton, type GuideStep } from "@entities/connect-guide/lib";
import type { OwnSubscription } from "@entities/subscription/api";
import { useCopyLink } from "@shared/lib/use-copy-link";
import { haptic, isMiniApp, openExternal } from "@shared/telegram";
import { Button } from "@shared/ui/Button";
import { DevicesIcon } from "@shared/ui/PlatformIcons";
import { PulseButton } from "@shared/ui/PulseButton";
import { QrCode } from "@shared/ui/QrCode";
import { StepTransition } from "@shared/ui/StepTransition";
import { Ripple } from "@shared/ui/Ripple";

import { Confetti } from "./Confetti";
import { HeroArt, SuccessArt } from "./HeroArt";

// this many downloads are equals: a grid, none of them the main one
const GRID_FROM = 4;
// one place for every step's text and picture, as much as a step full of buttons leaves: a text up to this long moves nothing
const TEXT = "min-h-[clamp(3lh,calc(var(--tg-viewport-stable-height,100dvh)-730px),5lh)] text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-muted-foreground compact:min-h-0 lg:min-h-[5lh]";
const ART = "flex shrink-0 items-center justify-center";
const ICON = "h-[clamp(96px,calc(var(--tg-viewport-stable-height,100dvh)-610px),160px)] compact:hidden lg:h-36";
// taller than an icon's place, about the same middle
const CODE = "-my-4 compact:my-0 compact:flex-1 lg:-my-6";

const STEP_ICONS: Record<StepIcon, LucideIcon> = {
  download: CloudUpload,
  plus: CircleFadingPlus,
  power: Power,
  settings: Settings,
  check: CircleCheck,
  link: Link2,
  qr: QrIcon,
  info: Info,
  shield: Shield,
  globe: Globe,
};

const ACCENT = "relative flex items-center border border-primary/35 bg-primary/15 text-sm text-primary transition-colors hover:bg-primary/20";
const CHIP = `${ACCENT} min-h-8 gap-1.5 rounded-full px-3.5 py-1 font-medium`;
const TILE = `${ACCENT} min-h-12 gap-2 rounded-3xl px-4 py-2 text-left font-semibold`;

type Look = "main" | "chip" | "tile";

/** How a deep link opens the app: a link to follow, or from a Mini App a hop through the browser. */
function deepLinkAction(button: DeepLinkButton, subscription: OwnSubscription): { href: string } | { onClick: () => void } {
  const link = buildDeepLink(button.template, button.encode, subscription.url);
  if (isMiniApp()) {
    // the Mini App webview can't open an app scheme: hop into the browser, onto a page that can, and
    // hand it the signature it checks the subscription with (the page is public, its address forgeable)
    const hop = encodeHop({ link, sub: subscription.url, sig: subscription.connect_signature, squad: subscription.external_squad ?? undefined });
    return {
      onClick: () => {
        haptic();
        openExternal(`${window.location.origin}/connect/open#${hop}`);
      },
    };
  }
  // a real anchor: browsers hand an app scheme to the OS from a followed link, a scripted navigation
  // to one is what gets swallowed
  return { href: link };
}

function StepAction({ action, icon: Icon, label, look }: { action: { href: string } | { onClick: () => void }; icon: LucideIcon; label: string; look: Look }) {
  if (look === "main") {
    return (
      <PulseButton {...action}>
        <Icon className="size-5 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </PulseButton>
    );
  }
  const className = look === "tile" ? TILE : CHIP;
  const content = (
    <>
      <Ripple />
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </>
  );
  return "href" in action ? (
    <a href={action.href} className={className}>
      {content}
    </a>
  ) : (
    <button type="button" onClick={action.onClick} className={className}>
      {content}
    </button>
  );
}

/** A guide's link: opened here, or copied to pass on to the device being set up. */
function ExternalAction({ button, copies, store, look }: { button: ExternalButton; copies: boolean; store: boolean; look: Look }) {
  const { t, i18n } = useTranslation();
  const [copied, copy] = useCopyLink(button.url);
  return (
    <StepAction
      action={{ onClick: copies ? () => void copy() : () => openExternal(button.url) }}
      icon={copies ? (copied ? Check : Copy) : store ? CloudUpload : ExternalLink}
      label={copies && copied ? t("connect.copied") : pickText(button.label, i18n.language)}
      look={look}
    />
  );
}

function CopySubscription({ url, look }: { url: string; look: "main" | "second" | "chip" }) {
  const { t } = useTranslation();
  const [copied, copy] = useCopyLink(url);
  const label = copied ? t("connect.copied") : t("connect.copyLink");
  const Icon = copied ? Check : Copy;
  if (look !== "second") return <StepAction action={{ onClick: () => void copy() }} icon={Icon} label={label} look={look} />;
  return (
    <Button variant="glass" size="lg" onClick={() => void copy()}>
      <Icon className="size-5" />
      {label}
    </Button>
  );
}

const chips = (children: ReactNode) => <div className="flex flex-wrap justify-center gap-2 py-1">{children}</div>;

/** What the step's buttons do, its main one first. */
function StepButtons({ step, subscription, here }: { step: GuideStep; subscription: OwnSubscription; here: boolean }) {
  const { t, i18n } = useTranslation();
  const { kind, external } = step;
  const link = (button: ExternalButton, i: number, look: Look) => (
    <ExternalAction key={i} button={button} copies={kind !== "text" && !here} store={kind === "install"} look={look} />
  );
  if (kind === "add") {
    // another device takes the subscription by the code above or a pasted link, not by an app link opened here
    const [main, ...rest] = here ? step.deepLinks : [];
    const open = (button: DeepLinkButton, i: number, look: Look) => (
      <StepAction key={`open-${i}`} action={deepLinkAction(button, subscription)} icon={Plus} label={pickText(button.label, i18n.language)} look={look} />
    );
    return (
      <>
        {/* from a Mini App a browser page opens first */}
        {main && isMiniApp() && <p className="pb-1 text-center text-xs text-muted-foreground">{t("connect.hopHint")}</p>}
        {main && open(main, 0, "main")}
        {rest.length + external.length > 0 && chips([...rest.map((b, i) => open(b, i + 1, "chip")), ...external.map((b, i) => link(b, i, "chip"))])}
        <CopySubscription url={subscription.url} look={main ? "second" : "main"} />
      </>
    );
  }
  if (external.length >= GRID_FROM) return <div className="mb-2 grid grid-cols-2 gap-2">{external.map((b, i) => link(b, i, "tile"))}</div>;
  return (
    <>
      {external[0] && link(external[0], 0, "main")}
      {external.length > 1 && chips(external.slice(1).map((b, i) => link(b, i, "chip")))}
    </>
  );
}

interface StepScreenProps {
  step: GuideStep;
  app: ConnectApp;
  subscription: OwnSubscription;
  here: boolean;
  /** a TV has no camera: no code for it to scan */
  tv: boolean;
  last: boolean;
  at: number;
  onNext: () => void;
  /** offered on the last step */
  onOtherDevice: () => void;
  onShowAll: () => void;
}

/** One step of the guide: its text, its picture or the code to scan, its buttons and the way on. */
export function StepScreen({ step, app, subscription, here, tv, at, last, onNext, onOtherDevice, onShowAll }: StepScreenProps) {
  const { t, i18n } = useTranslation();
  const { kind, installs, external } = step;
  const own = step.step.body ? pickText(step.step.body, i18n.language) : "";
  // A deep link's instructions can refer to a button we hide on another device.
  // A copy-only step can explain how to pair a TV, and its copy button is still here.
  const addHint = !step.deepLinks.length && own.trim() ? own : t(tv ? "connect.addHintTv" : "connect.addHintOther", { app: app.name });
  const adding = kind === "add" && !here;
  const scans = adding && !tv;
  const text =
    here || kind === "text"
      ? own
      : [
          kind === "install" && own,
          (kind === "install" || installs) && t("connect.appHintOther", { app: app.name }),
          kind === "add" && addHint,
        ]
          .filter(Boolean)
          .join("\n\n");
  const next = last ? (
    <>
      <Check className="size-5" />
      {t("connect.finish")}
    </>
  ) : (
    <>
      {t("connect.nextStep")}
      <ArrowRight className="size-5" />
    </>
  );
  return (
    <>
      {last && <Confetti />}
      {/* the title, the picture and "next" stand in the same places on every step; what changes cross-fades */}
      <StepTransition stepKey={at} className="flex flex-col gap-2 px-3 text-center">
        <h2 className="text-xl font-bold tracking-tight wrap-anywhere">{pickText(step.step.title, i18n.language)}</h2>
        <p className={TEXT}>{text}</p>
      </StepTransition>
      <StepTransition stepKey={at} className={`${ART} ${scans ? CODE : ICON}`}>
        {scans ? (
          <QrCode value={subscription.url} size={192} />
        ) : last && kind === "text" ? (
          <SuccessArt />
        ) : (
          <HeroArt icon={adding ? Tv : STEP_ICONS[step.step.icon]} small />
        )}
      </StepTransition>
      <div className="mt-auto flex flex-col gap-2">
        <StepTransition stepKey={at} className="flex flex-col gap-2 empty:hidden">
          <StepButtons step={step} subscription={subscription} here={here} />
          {last && (
            <Button variant="glass" size="lg" onClick={onOtherDevice}>
              <DevicesIcon className="size-5" />
              {t("connect.otherDevice")}
            </Button>
          )}
        </StepTransition>
        {/* the step's own button leads, if it has one */}
        {kind === "add" || external.length > 0 ? (
          <Button variant="glass" size="lg" onClick={onNext}>
            {next}
          </Button>
        ) : (
          <PulseButton onClick={onNext}>{next}</PulseButton>
        )}
        {/* a computer has every step in the list beside */}
        <button
          type="button"
          onClick={onShowAll}
          className="relative mx-auto mt-2 flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground lg:hidden"
        >
          <Ripple />
          <ListChecks className="size-4" />
          {t("connect.allSteps")}
        </button>
      </div>
    </>
  );
}

/** A step in the whole guide: its text and every button of its own. */
export function StepCard({ step, subscription, here }: { step: GuideStep; subscription: OwnSubscription; here: boolean }) {
  const { i18n } = useTranslation();
  const { title, body, icon, buttons } = step.step;
  const Icon = STEP_ICONS[icon];
  return (
    <div className="flex gap-3.5 rounded-3xl glass-panel p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-base font-bold wrap-anywhere">{pickText(title, i18n.language)}</span>
        {body && <span className="text-sm leading-relaxed wrap-anywhere whitespace-pre-line text-muted-foreground">{pickText(body, i18n.language)}</span>}
        {buttons.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {buttons.map((button, i) =>
              button.kind === "external" ? (
                <ExternalAction key={i} button={button} copies={step.kind !== "text" && !here} store={step.kind === "install"} look="chip" />
              ) : button.kind === "deep_link" && here ? (
                <StepAction key={i} action={deepLinkAction(button, subscription)} icon={Plus} label={pickText(button.label, i18n.language)} look="chip" />
              ) : (
                <CopySubscription key={i} url={subscription.url} look="chip" />
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
