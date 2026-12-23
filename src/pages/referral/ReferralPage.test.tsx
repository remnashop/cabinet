import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import "@shared/i18n";
import { until } from "@shared/testing/until";

import { ReferralPage } from "./ReferralPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLElement;

const program = {
  enabled: true,
  reward_type: "POINTS",
  reward_strategy: "PERCENT",
  reward_amounts: { "1": "10.00" },
  invitee_reward_type: "EXTRA_DAYS",
  invitee_reward_amount: 0,
  accrual_strategy: "EVERY_PAYMENT",
  max_level: 1,
  link_mode: "ONE_TIME",
  invite_max_active: 3,
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("makes a fresh link when the last one is spent while the page is open", async () => {
  let live: { token: string; expires_at: string }[] = [];
  let made = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith("/referrals/me/invites")) {
        if (init?.method === "POST") {
          made += 1;
          const invite = { token: `LINK${made}`, expires_at: "2026-12-14T10:00:00Z" };
          live = [...live, invite];
          return Response.json(invite, { status: 201 });
        }
        return Response.json({ items: live, total: live.length });
      }
      if (path.endsWith("/referrals/me")) {
        return Response.json({ referral_code: null, referrer_id: null, points: "0", bonus_days: 0, counts_by_level: {}, program });
      }
      if (path.includes("/auth/methods")) return Response.json({ oauth: [], email: true, telegram_deeplink: false });
      return Response.json({});
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ReferralPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await until(() => expect(container.textContent).toContain("ref=LINK1"));

  // a friend used it: the next refetch finds no live link
  live = [];
  await act(async () => client.invalidateQueries({ queryKey: ["referral", "invites"] }));

  await until(() => expect(container.textContent).toContain("ref=LINK2"));
  expect(made).toBe(2);
});

it("shows a failed link with a retry instead of an empty field", async () => {
  let failing = true;
  let made = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith("/referrals/me/invites")) {
        if (init?.method === "POST") {
          made += 1;
          if (failing) return Response.json({ detail: "boom", code: "INTERNAL" }, { status: 500 });
          return Response.json({ token: "LINK1", expires_at: "2026-12-14T10:00:00Z" }, { status: 201 });
        }
        return Response.json({ items: made && !failing ? [{ token: "LINK1", expires_at: "2026-12-14T10:00:00Z" }] : [], total: 0 });
      }
      if (path.endsWith("/referrals/me")) {
        return Response.json({ referral_code: null, referrer_id: null, points: "0", bonus_days: 0, counts_by_level: {}, program });
      }
      if (path.includes("/auth/methods")) return Response.json({ oauth: [], email: true, telegram_deeplink: false });
      return Response.json({});
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ReferralPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await until(() => expect(container.textContent).toContain("Retry"));
  expect(made).toBe(1);

  failing = false;
  const retry = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Retry"));
  await act(async () => retry?.click());
  await until(() => expect(container.textContent).toContain("ref=LINK1"));
  expect(made).toBe(2);
});

it("says the friend's reward comes after the first purchase when the shop sets it so", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = String(url);
      if (path.endsWith("/referrals/me")) {
        return Response.json({
          referral_code: "ABCDEFGH",
          referrer_id: null,
          points: "0",
          bonus_days: 0,
          counts_by_level: {},
          program: {
            ...program,
            link_mode: "PERMANENT",
            invitee_reward_amount: 3,
            invitee_reward_trigger: "FIRST_PURCHASE",
          },
        });
      }
      if (path.includes("/auth/methods")) return Response.json({ oauth: [], email: true, telegram_deeplink: false });
      return Response.json({});
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ReferralPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await until(() => expect(container.textContent).toContain("+3 bonus days after their first purchase"));
});
