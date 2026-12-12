import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { PurchasePage } from "./PurchasePage";

const state = vi.hoisted(() => ({ max: 1 as number | null, subs: [] as object[], plans: [9, 3], renewPlans: [9, 3] }));

const sub = (id: number, plan_id: number) => ({ id, plan_id, is_trial: false, status: "ACTIVE", expire_at: "2030-01-01T00:00:00Z" });
const plan = (id: number) => ({
  id,
  name: `Plan ${id}`,
  durations: [],
  traffic_limit: 0,
  device_limit: 0,
  traffic_limit_strategy: "NO_RESET",
  is_trial: false,
});

vi.mock("@entities/plan/api", () => ({
  PUBLIC_ACCESS: { plan_code: null, renew_subscription_id: null, change_subscription_id: null },
  useCatalogQuery: () => ({ isError: false, data: { items: state.plans.map(plan), anchor_currency: "RUB" } }),
  // a renewal catalog per subscription; plan 4 doesn't renew
  useRenewalCatalogQueries: (ids: number[]) => ids.map(() => ({ isPending: false, data: { items: state.renewPlans.map(plan) } })),
}));
vi.mock("@entities/plan/PlanIcon", () => ({ PlanIcon: () => null }));
vi.mock("@entities/shop/api", () => ({
  useCabinetSettingsQuery: () => ({ data: { max_active_subscriptions: state.max, payments_enabled: true } }),
}));
vi.mock("@entities/subscription/api", () => ({
  useSubscriptionsQuery: () => ({ isError: false, data: { items: state.subs } }),
}));
vi.mock("@widgets/page-header/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("@widgets/subscription-cards/SubscriptionCard", () => ({
  SubscriptionCard: ({ sub, children }: { sub: { id: number }; children: ReactNode }) => (
    <div>
      <i data-testid="card">{sub.id}</i>
      {children}
    </div>
  ),
}));
vi.mock("@widgets/support/SupportButton", () => ({ SupportButton: () => null }));
vi.mock("@widgets/support/use-support", () => ({ useSupport: () => ({ available: false }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Where() {
  const l = useLocation();
  return <i data-testid="where">{l.pathname + l.search}</i>;
}

async function render(url: string) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/purchase" element={<PurchasePage />} />
          <Route path="/purchase/:id" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>,
    ),
  );
  const links = () => [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  return {
    container,
    links,
    where: () => container.querySelector("[data-testid=where]")?.textContent,
    unmount: () => act(async () => root.unmount()),
  };
}

describe("PurchasePage at the subscription cap", () => {
  it("opens the only subscription's plan change, with a way to renew it", async () => {
    state.max = 1;
    state.subs = [sub(5, 9)];
    state.plans = [9, 3];
    const { container, links, where, unmount } = await render("/purchase");
    expect(where()).toBe("/purchase?type=CHANGE&sub=5");
    expect(container.textContent).toContain("change this one's plan");
    expect(links()).toContain("/purchase/9?type=RENEW&sub=5");
    await unmount();
  });

  it("lists the subscriptions to renew or change when there are several", async () => {
    state.max = 2;
    state.subs = [sub(5, 9), sub(7, 4)];
    const { container, links, where, unmount } = await render("/purchase");
    expect(where()).toBe("/purchase");
    expect([...container.querySelectorAll("[data-testid=card]")].map((c) => c.textContent)).toEqual(["5", "7"]);
    // plan 4 doesn't renew: only a change
    expect(links()).toEqual(["/purchase/9?type=RENEW&sub=5", "/purchase?type=CHANGE&sub=5", "/purchase?type=CHANGE&sub=7"]);
    await unmount();
  });

  it("shows no cap banner on a plan change opened from home", async () => {
    state.max = 1;
    state.subs = [sub(5, 9)];
    const { container, unmount } = await render("/purchase?type=CHANGE&sub=5");
    expect(container.textContent).not.toContain("Subscription limit reached");
    await unmount();
  });

  it("keeps a plan link's code on the way to the plan change", async () => {
    state.max = 1;
    state.subs = [sub(5, 3)];
    state.plans = [9];
    const { links, where, unmount } = await render("/purchase?code=vip");
    expect(where()).toBe("/purchase?type=CHANGE&sub=5&code=vip");
    expect(links()).toContain("/purchase/9?type=CHANGE&sub=5&code=vip");
    // the catalog holds only the link's plan: renewing still goes by the subscription's own
    expect(links()).toContain("/purchase/3?type=RENEW&sub=5");
    await unmount();
  });

  it("renews when the link's plan is the one the subscription is on", async () => {
    state.max = 1;
    state.subs = [sub(5, 9)];
    state.plans = [9];
    const { where, unmount } = await render("/purchase?code=vip");
    expect(where()).toBe("/purchase/9?type=RENEW&sub=5");
    await unmount();
  });

  it("stays on the plan change when the link's plan is the subscription's own and doesn't renew", async () => {
    state.max = 1;
    state.subs = [sub(5, 9)];
    state.plans = [9];
    state.renewPlans = [];
    const { where, unmount } = await render("/purchase?code=vip");
    expect(where()).toBe("/purchase?type=CHANGE&sub=5&code=vip");
    state.renewPlans = [9, 3];
    await unmount();
  });
});

describe("PurchasePage while fading out", () => {
  it("doesn't pull the customer back to the plan change on leaving", async () => {
    state.max = 1;
    state.subs = [sub(5, 9)];
    state.plans = [9, 3];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    // the app shell keeps the outgoing page mounted, reading the new location, until its fade ends
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/purchase"]}>
          <PurchasePage />
          <Link to="/profile" id="leave" />
          <Where />
        </MemoryRouter>,
      ),
    );
    const where = () => container.querySelector("[data-testid=where]")?.textContent;
    expect(where()).toBe("/purchase?type=CHANGE&sub=5");
    await act(async () => container.querySelector<HTMLElement>("#leave")?.click());
    expect(where()).toBe("/profile");
    await act(async () => root.unmount());
  });
});

describe("PurchasePage with a running paid subscription", () => {
  const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);

  it("renews the only one in one tap", async () => {
    state.max = null;
    state.subs = [{ ...sub(5, 9), plan_name: "Plan 9" }];
    state.plans = [9, 3];
    state.renewPlans = [9, 3];
    const { where, unmount } = await render("/purchase");
    expect(document.body.textContent).toContain("Your “Plan 9” subscription is still running");
    await act(async () => button("Renew")?.click());
    expect(where()).toBe("/purchase/9?type=RENEW&sub=5");
    await unmount();
  });

  it("keeps the plain question when there are several", async () => {
    state.max = null;
    state.subs = [sub(5, 9), sub(7, 3)];
    const { unmount } = await render("/purchase");
    expect(document.body.textContent).toContain("You can renew it on the home page");
    expect(button("Renew")).toBeUndefined();
    await unmount();
  });
});
