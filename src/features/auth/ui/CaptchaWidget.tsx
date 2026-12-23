import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { CaptchaConfig } from "@features/auth/api";
import { FormError } from "@shared/ui/FormError";

// Turnstile and hCaptcha expose the same explicit-render API under different globals
interface CaptchaApi {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}

const SCRIPTS: Record<CaptchaConfig["provider"], { src: string; global: "turnstile" | "hcaptcha" }> = {
  TURNSTILE: { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", global: "turnstile" },
  HCAPTCHA: { src: "https://js.hcaptcha.com/1/api.js?render=explicit", global: "hcaptcha" },
};

const loading = new Map<string, Promise<CaptchaApi>>();

function loadApi(provider: CaptchaConfig["provider"]): Promise<CaptchaApi> {
  const { src, global } = SCRIPTS[provider];
  let promise = loading.get(src);
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve((window as unknown as Record<string, CaptchaApi>)[global]);
      script.onerror = () => {
        loading.delete(src);
        reject(new Error(`${provider} failed to load`));
      };
      document.head.append(script);
    });
    loading.set(src, promise);
  }
  return promise;
}

/** Each send consumes a token. Reset the mounted widget before allowing another attempt. */
export function CaptchaWidget({
  config,
  round,
  onToken,
}: {
  config: CaptchaConfig;
  round: number;
  onToken: (token: string | null) => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  const widget = useRef<{ api: CaptchaApi; id: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let cancelled = false;
    onTokenRef.current(null);
    loadApi(config.provider)
      .then((api) => {
        if (cancelled || !ref.current) return;
        const id = api.render(ref.current, {
          sitekey: config.site_key,
          ...(config.provider === "TURNSTILE" && { action: "login_email" }),
          theme: "dark",
          callback: (token: string) => { if (!cancelled) onTokenRef.current(token); },
          "expired-callback": () => { if (!cancelled) onTokenRef.current(null); },
          "error-callback": () => { if (!cancelled) onTokenRef.current(null); },
        });
        widget.current = { api, id };
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      const current = widget.current;
      widget.current = null;
      if (current) current.api.remove(current.id);
    };
  }, [config.provider, config.site_key]);

  useEffect(() => {
    const current = widget.current;
    if (!current) return;
    onTokenRef.current(null);
    current.api.reset(current.id);
  }, [round]);

  if (failed) return <FormError>{t("auth.captchaUnavailable")}</FormError>;
  return <div ref={ref} className="flex min-h-[65px] justify-center" />;
}
