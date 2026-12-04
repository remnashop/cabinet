import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import i18n from "@shared/i18n";
import { ApiError } from "@shared/api/http";

import { SetPasswordDialog } from "./SetPasswordDialog";

const savePassword = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@features/auth/api", () => ({ savePassword }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
let client: QueryClient;
const onClose = vi.fn();

beforeEach(async () => {
  savePassword.mockClear();
  onClose.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SetPasswordDialog open onClose={onClose} />
      </QueryClientProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// a dialog renders outside the container
const text = () => document.body.textContent ?? "";

async function submit(password: string, repeat: string) {
  const fields = [...document.body.querySelectorAll<HTMLInputElement>("input[type=password]")];
  await act(async () => {
    [password, repeat].forEach((value, i) => {
      // React tracks the value itself; the native setter makes its onChange fire
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(fields[i], value);
      fields[i].dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  await act(async () => document.body.querySelector("form")!.requestSubmit());
}

it("refuses a password shorter than the backend takes, without asking it", async () => {
  await submit("1234567", "1234567");

  expect(text()).toContain(i18n.t("password.tooShort", { min: 8 }));
  expect(savePassword).not.toHaveBeenCalled();
});

it("refuses two different passwords, without asking the backend", async () => {
  await submit("correct horse", "correct hors");

  expect(text()).toContain(i18n.t("password.mismatch"));
  expect(savePassword).not.toHaveBeenCalled();
});

it("saves the password, reloads the current user and says it is saved", async () => {
  const invalidate = vi.spyOn(client, "invalidateQueries");

  await submit("correct horse", "correct horse");

  expect(savePassword).toHaveBeenCalledWith("correct horse");
  await vi.waitFor(() => expect(text()).toContain(i18n.t("password.saved")));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] });
  expect(onClose).toHaveBeenCalledOnce();
});

it("says the backend's refusal inside the dialog and keeps it open", async () => {
  savePassword.mockRejectedValueOnce(new ApiError(400, "A password needs a linked email", "CABINET_PASSWORD_EMAIL_REQUIRED"));

  await submit("correct horse", "correct horse");

  await vi.waitFor(() => expect(text()).toContain(i18n.t("apiErrors.CABINET_PASSWORD_EMAIL_REQUIRED")));
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).not.toContain(i18n.t("password.saved"));
});
