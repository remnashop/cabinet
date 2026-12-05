import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import i18n from "@shared/i18n";
import { ApiError } from "@shared/api/http";
import { until } from "@shared/testing/until";

import { PasswordLogin } from "./PasswordLogin";

const api = vi.hoisted(() => ({
  passwordSignIn: vi.fn(async () => ({ access_token: "a", expires_in: 900 })),
  completeLogin: vi.fn(),
}));
vi.mock("@features/auth/api", () => ({ authApi: { passwordSignIn: api.passwordSignIn }, completeLogin: api.completeLogin }));
// stands in for the provider's iframe: a click "solves" it
vi.mock("@features/auth/ui/CaptchaWidget", () => ({
  CaptchaWidget: ({ round, onToken }: { round: number; onToken: (token: string | null) => void }) => (
    <button type="button" data-captcha onClick={() => onToken(`token-${round}`)} />
  ),
}));
vi.mock("@entities/legal/api", () => ({ useShownLegalLocale: () => "en" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;

beforeEach(() => {
  api.passwordSignIn.mockClear();
  api.completeLogin.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(captcha: boolean) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
        <PasswordLogin captcha={captcha ? { provider: "TURNSTILE", site_key: "site" } : null} />
      </QueryClientProvider>,
    ),
  );
}

async function type(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    // React tracks the value itself; the native setter makes its onChange fire
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const fill = async () => {
  await type("input[type=email]", " ann@mail.ru ");
  await type("input[type=password]", "correct horse");
};
const submit = () => container.querySelector<HTMLButtonElement>("button[type=submit]")!;

it("signs in with the trimmed email, the password and the legal locale", async () => {
  await render(false);
  expect(submit().disabled).toBe(true);

  await fill();
  await act(async () => container.querySelector("form")!.requestSubmit());

  expect(api.passwordSignIn).toHaveBeenCalledWith("ann@mail.ru", "correct horse", undefined, "en");
  await until(() => expect(api.completeLogin).toHaveBeenCalledWith({ access_token: "a", expires_in: 900 }));
});

it("waits for a solved captcha and sends its token", async () => {
  await render(true);
  await fill();
  expect(submit().disabled).toBe(true);

  await act(async () => container.querySelector<HTMLButtonElement>("[data-captcha]")!.click());
  await act(async () => submit().click());

  await until(() => expect(api.passwordSignIn).toHaveBeenCalledWith("ann@mail.ru", "correct horse", "token-0", "en"));
});

it("says a refused sign-in under the form and stays signed out", async () => {
  api.passwordSignIn.mockRejectedValueOnce(new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS"));
  await render(false);
  await fill();

  await act(async () => container.querySelector("form")!.requestSubmit());

  await until(() => expect(container.textContent).toContain(i18n.t("apiErrors.INVALID_CREDENTIALS")));
  expect(api.completeLogin).not.toHaveBeenCalled();
});
