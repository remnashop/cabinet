import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";
import { CaptchaWidget } from "./CaptchaWidget";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  document.querySelectorAll("script[src*='api.js']").forEach((script) => script.remove());
});

it.each(["TURNSTILE", "HCAPTCHA"] as const)("resets the mounted %s widget on retry", async (provider) => {
  const api = {
    render: vi.fn((_element: HTMLElement, _options: Record<string, unknown>) => "email-widget"),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  vi.stubGlobal(provider.toLowerCase(), api);
  const onToken = vi.fn();
  const render = (round: number) => (
    <CaptchaWidget config={{ provider, site_key: "site" }} round={round} onToken={onToken} />
  );
  await act(async () => root.render(render(0)));
  await act(async () => {
    document.querySelector("script[src*='api.js']")!.dispatchEvent(new Event("load"));
  });
  const options = api.render.mock.calls[0][1];
  expect(options.sitekey).toBe("site");
  if (provider === "TURNSTILE") expect(options.action).toBe("login_email");
  else expect(options).not.toHaveProperty("action");
  expect(api.reset).not.toHaveBeenCalled();

  const solve = options.callback as (token: string) => void;
  solve("first");
  expect(onToken).toHaveBeenLastCalledWith("first");
  await act(async () => root.render(render(1)));
  expect(onToken).toHaveBeenLastCalledWith(null);
  expect(api.reset).toHaveBeenCalledWith("email-widget");
  expect(api.render).toHaveBeenCalledTimes(1);

  await act(async () => root.render(null));
  expect(api.remove).toHaveBeenCalledWith("email-widget");
  solve("stale");
  expect(onToken).toHaveBeenLastCalledWith(null);
});
