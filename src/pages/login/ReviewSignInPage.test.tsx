import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearAccessToken, getAccessToken } from "@shared/api/tokens";
import "@shared/i18n";

import { ReviewSignInPage } from "./ReviewSignInPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;
let fetchMock: ReturnType<typeof vi.fn>;

async function render() {
  const router = createMemoryRouter([{ path: "/login/review", element: <ReviewSignInPage /> }], {
    initialEntries: ["/login/review"],
  });
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });
}

function type(name: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(async () => {
    container.querySelector("form")!.requestSubmit();
  });
  await act(async () => {});
}

const reviewCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/review"));

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clearAccessToken();
  vi.unstubAllGlobals();
});

describe("ReviewSignInPage", () => {
  it("signs in with the issued login and password", async () => {
    fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/auth/review")
        ? Response.json({ access_token: "review-token", expires_in: 900 })
        : Response.json({ items: [], total: 0 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await render();

    type("login", " review-abc123 ");
    type("password", "Secret123");
    await submit();

    expect(reviewCalls()).toHaveLength(1);
    const body = JSON.parse(String((reviewCalls()[0][1] as RequestInit).body));
    expect(body).toMatchObject({ login: "review-abc123", password: "Secret123" });
    expect(getAccessToken()).toBe("review-token");
  });

  it("shows the refusal", async () => {
    fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/auth/review")
        ? Response.json({ detail: "Invalid login or password", code: "INVALID_CREDENTIALS" }, { status: 401 })
        : Response.json({ items: [], total: 0 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await render();

    type("login", "review-abc123");
    type("password", "wrong");
    await submit();

    // the refusal goes through the response body and the mutation's error state: more than one tick
    await act(() => vi.waitFor(() => expect(container.textContent).toContain("Wrong login or password")));
    expect(getAccessToken()).toBeNull();
  });
});
