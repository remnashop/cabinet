import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { SupportPage } from "./SupportPage";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), enabled: undefined as boolean | undefined }));
vi.mock("@entities/shop/api", () => ({
  useCabinetSettingsQuery: () => ({ data: { support_tickets_enabled: api.enabled } }),
}));
vi.mock("@entities/session/api", () => ({ useMeQuery: () => ({ data: { id: 5, role: "USER" } }) }));
vi.mock("@shared/api/http", () => ({
  apiGet: api.get,
  apiPost: api.post,
  ApiError: class extends Error {},
  getErrorMessage: () => "Failed",
}));
vi.mock("@widgets/page-header/PageHeader", () => ({ PageHeader: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ticket = { id: 42, subject: "Example", updated_at: "2026-10-10T12:00:00Z", closed: false, answered: false };
const container = document.createElement("div");
let cleanup: () => Promise<void>;

async function render() {
  const client = new QueryClient();
  document.body.append(container);
  const root = createRoot(container);
  cleanup = async () => {
    await act(async () => root.unmount());
    container.remove();
    client.clear();
  };
  await act(async () => root.render(<QueryClientProvider client={client}><SupportPage /></QueryClientProvider>));
}

afterEach(async () => {
  await cleanup();
  vi.resetAllMocks();
  api.enabled = undefined;
});

async function until(text: string) {
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain(text);
  });
}

async function fill(selector: "input" | "textarea", value: string) {
  const field = container.querySelector(selector)!;
  await act(async () => {
    const prototype = selector === "input" ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("does not fetch private data when the server omits the switch", async () => {
  await render();
  expect(container.textContent).toContain("unavailable");
  expect(api.get).not.toHaveBeenCalled();
});

it("opens a ticket, keeps the draft after an error and replies in the same conversation", async () => {
  api.enabled = true;
  api.get.mockResolvedValueOnce({ items: [], total: 0 }).mockResolvedValue({
    ticket, items: [{ id: 1, body: "Question", staff: false, created_at: ticket.updated_at }], total: 1,
  });
  api.post.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(ticket).mockResolvedValueOnce(null);
  await render();
  await until("New ticket");
  await act(async () => container.querySelector("button")!.click());
  await fill("input", " Example ");
  await fill("textarea", "   ");
  const send = () => container.querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(send().disabled).toBe(true);
  await fill("textarea", " Question ");
  await act(async () => send().click());
  expect(container.querySelector("textarea")?.value).toBe(" Question ");
  expect(container.textContent).toContain("Failed");
  await act(async () => send().click());
  expect(api.post).toHaveBeenLastCalledWith("/support/tickets/me", { subject: "Example", body: "Question" });
  await until("Question");
  await fill("textarea", "Follow-up");
  await act(async () => send().click());
  expect(api.post).toHaveBeenLastCalledWith("/support/tickets/me/42/messages", { body: "Follow-up" });
  expect(container.querySelector("textarea")?.value).toBe("");
});

it("shows staff replies as text and leaves a closed conversation read-only", async () => {
  api.enabled = true;
  api.get.mockResolvedValueOnce({ items: [ticket], total: 1 }).mockResolvedValue({
    ticket: { ...ticket, closed: true },
    items: [{ id: 2, body: "<b>All done</b>", staff: true, created_at: ticket.updated_at }], total: 1,
  });
  await render();
  await until("Example");
  await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent.includes("Example"))!.click());
  await until("<b>All done</b>");
  expect(container.textContent).toContain("Closed");
  expect(container.querySelector("textarea")).toBeNull();
});
