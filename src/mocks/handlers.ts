import { http, HttpResponse } from "msw";

import { linkDigest } from "@entities/connect-guide/lib";
import { API_BASE } from "@shared/api/http";
import type { AccessToken } from "@shared/api/tokens";

import { loadScenario } from "./scenario";

const scenario = loadScenario();

const API = API_BASE;
const MOCK_CODE = "000000";
const MOCK_CSRF = "mock-csrf";
// any well-formed VAPID public key (65 bytes, base64url)
const MOCK_VAPID_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";

// the real refresh token is an httponly cookie MSW can't set; a sessionStorage flag stands in
// for it so a reload keeps the mock session the way the cookie keeps a real one
const SESSION_KEY = "mock_cabinet_session";
const hasSession = () => sessionStorage.getItem(SESSION_KEY) === "1";
const setSession = (value: boolean) =>
  value ? sessionStorage.setItem(SESSION_KEY, "1") : sessionStorage.removeItem(SESSION_KEY);
const MOCK_BOT_TOKEN = "mock_signin_token_0123456789";
const BOT_TOKEN_SPENT_KEY = "mock_bot_token_spent";
let issued = 0;

function signedIn() {
  setSession(true);
  issued += 1;
  const token: AccessToken = { access_token: `mock-access-${issued}`, expires_in: 900 };
  return HttpResponse.json(token, { headers: { "Set-Cookie": `cabinet_csrf_token=${MOCK_CSRF}; Path=/` } });
}

function mockRecurringTerms(days: number) {
  return {
    terms_id: "c".repeat(64),
    summary: `Charges up to 299 RUB every ${days} days, starting a day before expiry.`,
    text: "Automatic renewal terms\n\nCharges up to 299 RUB for each renewal. Withdraw any time.",
    amount_limit: "299",
    currency: "RUB",
    duration_days: days,
  };
}

const autoRenew = new Map<number, boolean>();

const mockCard = { kind: "BANK_CARD", expiry_month: 8, expiry_year: 2028, one_tap: true };
let savedCards = [
  { ...mockCard, id: 1, last4: "4444", auto_renew_subscription_ids: [1, 2] },
  { ...mockCard, id: 2, last4: "5555", auto_renew_subscription_ids: [] as number[] },
];

function autoRenewState(subscriptionId: number) {
  const enabled = autoRenew.get(subscriptionId) ?? false;
  return {
    subscription_id: subscriptionId,
    terms: enabled ? null : mockRecurringTerms(30),
    accepted_terms: enabled ? mockRecurringTerms(30) : null,
    enabled,
    // a trial is never renewed, so never automatically either
    available: !subscriptions.find((s) => s.id === subscriptionId)?.is_trial,
    customer_disabled: !enabled && autoRenew.has(subscriptionId),
    can_disable: enabled,
    paused: false,
    retrying: false,
    payment_pending: false,
    payment_in_flight: false,
    next_payment_at: enabled ? daysFromNow(29) : null,
    next_retry_at: null,
    amount_limit: "299",
    currency: "RUB",
    duration_days: 30,
    last_error: null,
  };
}

function apiError(status: number, code: string, detail: string) {
  return HttpResponse.json({ detail, code }, { status });
}

let me = {
  id: 1,
  name: "Dev User",
  email: null as string | null,
  role: "USER",
  telegram_id: null as number | null,
  username: null,
  language: "ru",
  created_at: "2026-01-15T10:00:00Z",
  points: scenario.points.toFixed(2),
  bonus_days: scenario.bonusDays,
  personal_discount: scenario.discount,
  purchase_discount: 0,
  loyalty_discount: 0,
};

const GB = 1024 ** 3;
const DAY = 86_400_000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

interface MockSubscription {
  id: number;
  status: "ACTIVE" | "LIMITED" | "EXPIRED" | "DISABLED" | "DELETED";
  is_trial: boolean;
  expire_at: string;
  url: string;
  effective_traffic_limit: number; // whole GB
  effective_device_limit: number;
  traffic_limit_strategy: string;
  plan_name: string;
  plan_id: number;
  plan_traffic_limit: number;
  plan_device_limit: number;
  plan_traffic_limit_strategy: string;
  used_traffic: number | null; // bytes
  link_reset_at: string | null;
  grace_until?: string | null;
  held?: boolean;
  hold_until?: string | null;
  hold_reason?: "TORRENT" | "SHARING" | "ABUSE" | "PAYMENT_REVIEW" | "OTHER" | null;
  hold_comment?: string | null;
}

const soldTerms = (traffic: number, devices: number) => ({
  plan_traffic_limit: traffic,
  plan_device_limit: devices,
  plan_traffic_limit_strategy: "NO_RESET",
});
const TEMPLATES = [
  // sold on the catalog's current terms, so a renewal shows no "terms changed"
  { plan_name: "Премиум", plan_id: 2, url: "https://sub.example.com/premium", ...soldTerms(100, 3) },
  { plan_name: "Базовый", plan_id: 1, url: "https://sub.example.com/basic", ...soldTerms(50, 2) },
  { plan_name: "Безлимит", plan_id: 3, url: "https://sub.example.com/unlimited", ...soldTerms(0, 5) },
];
// the cards' alert demo: one card per look, [days left, % of 100 GB used, status, grace days left]
const ALERT_DEMO: [number, number, MockSubscription["status"], number?][] = [
  [27, 12, "ACTIVE"], // calm
  [3, 12, "ACTIVE"], // orange: three days
  [1, 12, "ACTIVE"], // red: a day
  [40, 70, "ACTIVE"], // orange: 70% used
  [40, 95, "ACTIVE"], // red: 95% used
  [40, 100, "ACTIVE"], // used up: LIMITED
  [-2, 30, "EXPIRED"], // expired
  [-2, 30, "EXPIRED", 1], // expired, in grace
  [40, 30, "DISABLED"], // paused until a date, with a reason and a comment
  [40, 30, "DISABLED"], // paused until lifted, the shop's comment only
];
// the pauses of the demo's last two cards
const HOLD_DEMO: Partial<MockSubscription>[] = [
  { held: true, hold_until: daysFromNow(5), hold_reason: "TORRENT", hold_comment: "Пишите в поддержку, если это ошибка." },
  { held: true, hold_until: null, hold_reason: "OTHER", hold_comment: "Проверяем жалобу на ваш аккаунт." },
];
let subscriptions: MockSubscription[] = scenario.alertDemo
  ? ALERT_DEMO.map(([days, used, status, grace], i) =>
      limitedWhenUsedUp({
        ...TEMPLATES[i % TEMPLATES.length],
        id: i + 1,
        status,
        is_trial: false,
        expire_at: daysFromNow(days),
        effective_traffic_limit: 100,
        effective_device_limit: scenario.deviceLimit,
        traffic_limit_strategy: "NO_RESET",
        used_traffic: used * GB,
        link_reset_at: null,
        grace_until: grace === undefined ? null : daysFromNow(grace),
        ...HOLD_DEMO[i - (ALERT_DEMO.length - HOLD_DEMO.length)],
      }),
    )
  : TEMPLATES.slice(0, scenario.subscriptions).map((template, i) => mockSubscription(template, i));

// as the panel: a subscription that has used up its traffic is LIMITED, not ACTIVE
function limitedWhenUsedUp(sub: MockSubscription): MockSubscription {
  const usedUp = sub.effective_traffic_limit > 0 && (sub.used_traffic ?? 0) >= sub.effective_traffic_limit * GB;
  return sub.status === "ACTIVE" && usedUp ? { ...sub, status: "LIMITED" } : sub;
}

function mockSubscription(template: (typeof TEMPLATES)[number], i: number): MockSubscription {
  return limitedWhenUsedUp({
  ...template,
  id: i + 1,
  status: i === 0 ? scenario.status : "ACTIVE",
  is_trial: i === 0 && scenario.trial,
  ...(i === 0 && scenario.trial ? { plan_name: "Пробный", plan_id: 0 } : {}),
  expire_at: daysFromNow(i === 0 ? scenario.daysLeft : 60 + i * 30),
  effective_traffic_limit: scenario.trafficLimit,
  effective_device_limit: scenario.deviceLimit,
  traffic_limit_strategy: "NO_RESET",
  used_traffic: (i === 0 ? scenario.trafficUsed : 12.4) * GB,
  link_reset_at: null,
  });
}

const device = (hwid: string, platform: string, device_model: string, name: string | null = null) => ({
  hwid,
  name,
  platform,
  os_version: platform === "iOS" ? "18.1" : null,
  device_model,
  app: "Happ 2.1.0",
  user_agent: "Happ/2.1.0",
  created_at: "2026-09-01T09:00:00Z",
});
const MODELS: [string, string][] = [
  ["iOS", "iPhone 15"],
  ["Windows", "Desktop PC"],
  ["Android", "Pixel 8"],
  ["macOS", "MacBook Air"],
  ["Android", "Galaxy Tab"],
  ["Linux", "ThinkPad"],
];
const devices: Record<number, ReturnType<typeof device>[]> = Object.fromEntries(
  subscriptions.map((sub) => [
    sub.id,
    Array.from({ length: scenario.devices }, (_, i) => {
      const [platform, model] = MODELS[i % MODELS.length];
      return device(`hwid-${sub.id}-${i}`, platform, model, i === 0 ? "Мой телефон" : null);
    }),
  ]),
);

let trialAvailable = scenario.trialAvailable;
let nextSubscriptionId = subscriptions.length + 1;

const PRICES: Record<number, number[]> = {
  1: [149, 399, 749, 1399],
  2: [299, 799, 1499, 2799],
  3: [499, 1299, 2399, 4499],
};
const DURATIONS = [30, 90, 180, 365];
// one plan with both, one with the badge only, one with the description only
const PLAN_TEXT: Record<number, { description?: string; badge?: "POPULAR" | "BEST_VALUE" }> = {
  1: { description: "Для одного телефона и ноутбука: соцсети, почта, музыка" },
  2: { description: "Для всей семьи: видео в 4K, игры и звонки без задержек", badge: "POPULAR" },
  3: { badge: "BEST_VALUE" },
};
// the second plan runs a promotion: its catalog prices and the quote take it off
const PROMO: Record<number, number> = { 2: 20 };
const promoPrice = (price: number, currency: string, percent: number | undefined) =>
  percent ? (currency === "XTR" ? String(Math.round(price * (1 - percent / 100))) : (price * (1 - percent / 100)).toFixed(2)) : null;
const plan = (id: number, name: string, traffic: number, device_limit: number) => ({
  id,
  name,
  description: PLAN_TEXT[id]?.description ?? null,
  badge: PLAN_TEXT[id]?.badge ?? null,
  type: "BOTH",
  traffic_limit_strategy: "NO_RESET",
  traffic_limit: traffic,
  device_limit,
  is_trial: false,
  order_index: id,
  durations: DURATIONS.map((days, i) => ({
    days,
    order_index: i,
    prices: [
      { currency: "RUB", price: `${PRICES[id][i]}.00`, discounted_price: promoPrice(PRICES[id][i], "RUB", PROMO[id]) },
      {
        currency: "XTR",
        price: String(Math.round(PRICES[id][i] / 2)),
        discounted_price: promoPrice(Math.round(PRICES[id][i] / 2), "XTR", PROMO[id]),
      },
    ],
  })),
  discount_percent: PROMO[id] ?? 0,
  discount_ends_at: PROMO[id] ? daysFromNow(5) : null,
});
const catalog = [plan(1, "Базовый", 50, 2), plan(2, "Премиум", 100, 3), plan(3, "Безлимит", 0, 5)];
// the trial: out of the catalog, as on the backend; the quote still prices it
const TRIAL_PLAN = {
  ...plan(1, "Пробный", 10, 1),
  id: 9,
  description: null,
  badge: null,
  is_trial: true,
  durations: [
    {
      days: 3,
      order_index: 0,
      prices: scenario.trialPaid
        ? [
            { currency: "RUB", price: "49.00" },
            { currency: "XTR", price: "25" },
          ]
        : [
            { currency: "RUB", price: "0" },
            { currency: "XTR", price: "0" },
          ],
    },
  ],
};

let referral = {
  referral_code: scenario.referralOneTime ? null : "IVAN42",
  referrer_id: null as number | null,
  points: scenario.points.toFixed(2),
  bonus_days: scenario.bonusDays,
  counts_by_level: scenario.referralEmpty ? {} : { "1": 5, "2": 2, "3": 1 },
  program: {
    enabled: scenario.referral,
    reward_type: "POINTS",
    reward_strategy: "PERCENT",
    reward_amounts: { "1": "10.00", "2": "5.00", "3": "2.00" },
    invitee_reward_type: "EXTRA_DAYS",
    invitee_reward_amount: 3,
    accrual_strategy: "EVERY_PAYMENT",
    max_level: 3,
    link_mode: scenario.referralOneTime ? "ONE_TIME" : "PERMANENT",
    invite_max_active: 3,
  },
};

const newInvite = () => ({
  token: Math.random().toString(36).slice(2, 14).toUpperCase().padEnd(12, "0"),
  expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
});
const invites: { token: string; expires_at: string }[] = scenario.referralOneTime ? [newInvite()] : [];

const PERSONAL_DISCOUNT = scenario.discount;

const text = (ru: string, en: string) => ({ ru, en });
const guideApp = (id: string, name: string, store: string, template: string, featured = false, apk?: string) => ({
  id,
  name,
  featured,
  steps: [
    {
      title: text(`Установите ${name}`, `Install ${name}`),
      body: text("Скачайте приложение и откройте его один раз.", "Download the app and open it once."),
      icon: "download",
      // with an apk: two store links, each under its own label
      buttons: apk
        ? [
            { kind: "external", label: text("Google Play", "Google Play"), url: store },
            { kind: "external", label: text("Скачать APK", "Download APK"), url: apk },
          ]
        : [{ kind: "external", label: text("Скачать", "Download"), url: store }],
    },
    {
      title: text("Добавьте подписку", "Add the subscription"),
      body: text(
        "Нажмите «Добавить» — приложение откроется с вашей подпиской.",
        "Tap “Add” and the app opens with your subscription.",
      ),
      icon: "plus",
      buttons: [
        { kind: "deep_link", label: text("Добавить", "Add"), template, encode: "raw" },
        { kind: "copy_link", label: text("Скопировать ссылку", "Copy link") },
      ],
    },
    {
      title: text("Подключитесь", "Connect"),
      body: text("Выберите сервер и нажмите кнопку включения.", "Pick a server and tap the power button."),
      icon: "power",
      buttons: [],
    },
  ],
});
const APPLE = "https://apps.apple.com/app/happ-proxy-utility/id6504287215";
const GOOGLE = "https://play.google.com/store/apps/details?id=com.happproxy";
const HAPP_APK = "https://github.com/Happ-proxy/happ-android/releases/latest";
const plainStep = (icon: string, title: ReturnType<typeof text>, body: ReturnType<typeof text>) => ({ title, body, icon, buttons: [] });
// six downloads and steps of the shop's own around the adding
const linuxApp = (() => {
  const app = guideApp("hiddify", "Hiddify", APPLE, "hiddify://import/{{SUBSCRIPTION_LINK}}", true);
  const [install, add, connect] = app.steps;
  const files = [".deb, x64", ".deb, ARM", ".rpm, x64", ".rpm, ARM", "AppImage, x64", "AppImage, ARM"];
  return {
    ...app,
    steps: [
      { ...install, buttons: files.map((name) => ({ kind: "external", label: text(name, name), url: "https://github.com/hiddify/hiddify-app/releases/latest" })) },
      plainStep(
        "shield",
        text("Разрешите запуск файла", "Allow the file to run"),
        text("Нужно только для AppImage. Откройте свойства файла и включите «Разрешить запуск как программы».", "Only for AppImage. Open the file's properties and allow executing it as a program."),
      ),
      add,
      plainStep(
        "settings",
        text("Включите режим TUN", "Turn on TUN mode"),
        text("Без этого VPN будет работать только в браузере.\n\nВ приложении откройте «Настройки» → «Режим работы» и выберите «VPN».", "Without it the VPN works in the browser only.\n\nIn the app open Settings → Mode and choose VPN."),
      ),
      connect,
    ],
  };
})();
const connectGuide = {
  platforms: [
    {
      id: "ios",
      apps: [
        guideApp("happ", "Happ", APPLE, "happ://add/{{SUBSCRIPTION_LINK}}", true),
        guideApp("v2raytun", "v2RayTun", APPLE, "v2raytun://import/{{SUBSCRIPTION_LINK}}"),
      ],
    },
    {
      id: "android",
      apps: [
        guideApp("happ", "Happ", GOOGLE, "happ://add/{{SUBSCRIPTION_LINK}}", true, HAPP_APK),
        guideApp("hiddify", "Hiddify", GOOGLE, "hiddify://import/{{SUBSCRIPTION_LINK}}"),
      ],
    },
    { id: "windows", apps: [guideApp("happ", "Happ", APPLE, "happ://add/{{SUBSCRIPTION_LINK}}", true)] },
    { id: "macos", apps: [guideApp("happ", "Happ", APPLE, "happ://add/{{SUBSCRIPTION_LINK}}", true)] },
    { id: "linux", apps: [linuxApp, guideApp("throne", "Throne", APPLE, "throne://import/{{SUBSCRIPTION_LINK}}")] },
    { id: "androidtv", apps: [guideApp("happ", "Happ", GOOGLE, "happ://add/{{SUBSCRIPTION_LINK}}", true)] },
    // no app: the "not available" screen
    { id: "appletv", apps: [] },
  ],
};

const identities = [
  { kind: "TELEGRAM", linked: true, label: "@dev", editable: true },
  { kind: "EMAIL", linked: false, label: null, editable: true },
  { kind: "GOOGLE", linked: false, label: null, editable: true },
  { kind: "YANDEX", linked: false, label: null, editable: true },
];

const STATUSES = ["PAID", "PAID", "PENDING", "CANCELED", "FAILED", "PAID", "REFUNDED"];
const GATEWAYS = ["YOOKASSA", "TELEGRAM_STARS", "CRYPTOPAY"];
// [plan's own %, user %, the user discount's source]: some orders discounted every way, to look at the strike
const HISTORY_DISCOUNTS: [number, number, string][] = [
  [0, 10, "LOYALTY"],
  [0, 0, "NONE"],
  [20, 0, "NONE"],
  [10, 5, "PERSONAL"],
];
const historyTransactions = Array.from({ length: 25 }, (_, i) => {
  const stars = i % 3 === 1;
  const base = stars ? 150 : 149 + (i % 4) * 100;
  const [planPercent, userPercent, source] = stars ? [0, 0, "NONE"] : HISTORY_DISCOUNTS[i % 4];
  return {
    id: 900 - i,
    status: STATUSES[i % STATUSES.length],
    final_price: String(Math.round(base * (1 - planPercent / 100) * (1 - userPercent / 100))),
    base_price: String(base),
    change_credit: "0",
    plan_discount_percent: planPercent,
    discount_percent: userPercent,
    discount_source: source,
    currency: stars ? "XTR" : "RUB",
    purchase_type: ["NEW", "RENEW", "CHANGE"][i % 3],
    gateway_type: GATEWAYS[i % 3],
    payment_method: GATEWAYS[i % 3] === "YOOKASSA" ? "SBP" : null,
    plan_name: ["Премиум", "Базовый", "Безлимит"][i % 3],
    duration_days: [30, 90, 365][i % 3],
    created_at: i === 24 ? null : daysFromNow(-i * 6 - 1),
  };
});

// order id -> how many times it was polled; PAID from the second poll
interface MockOrder {
  polls: number;
  body: {
    plan_id: number;
    duration_days: number;
    currency: string;
    purchase_type: string;
    gateway_type: string;
    payment_method?: string;
    saved_method_id?: number;
    target_subscription_id?: number;
  };
}
// kept in sessionStorage: a browser payment leaves via a full-page redirect, which restarts the mocks
const ORDERS_KEY = "mock_orders";
const orders: Record<number, MockOrder> = JSON.parse(sessionStorage.getItem(ORDERS_KEY) ?? "{}");
const saveOrders = () => sessionStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
let nextOrderId = 100 + Object.keys(orders).length;

const MOCK_LINK_TOKEN = "mock_link_token_0123456789";
const MOCK_SIGNIN_START = "mock_signin_start_0123456789";

// the backend's signature is an HMAC; the mock's is the link's digest, which verify compares against. A phone on the
// LAN over plain http has no crypto.subtle: no signature then, only the Mini App hop (which needs it too) is lost
const mockSignature = async (url: string) => (crypto.subtle ? linkDigest(url) : "");

// a full-page OAuth round trip restarts the mocks, so only in-page links stay visible in the list
let telegramLinkPolls = 0;
let botSignInPolls = 0;

function linked(kind: string, label: string) {
  const identity = identities.find((i) => i.kind === kind);
  const already = identity?.linked ?? false;
  if (identity) Object.assign(identity, { linked: true, label });
  return HttpResponse.json({ status: already ? "already_linked" : "linked" });
}

function unauthorized(request: Request) {
  return request.headers.get("Authorization")?.startsWith("Bearer mock-access-")
    ? null
    : apiError(401, "NOT_AUTHENTICATED", "Not authenticated");
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
let notificationsRead = false;
let notificationsCleared = false;
const notificationItems = () =>
  [
    { id: 20, event_type: "PaymentsRestored", title: "Оплата снова доступна", body: "Теперь можно оформить или продлить подписку.", url: "/purchase", created_at: minutesAgo(1), read: false },
    { id: 19, event_type: "SubscriptionPurchasedEvent", title: "Подписка активирована", body: "Осталось подключить устройство — это займёт пару минут.", url: "/?sub=1", created_at: minutesAgo(5), read: false },
    { id: 18, event_type: "SubscriptionRenewedEvent", title: "Подписка продлена", body: "Срок подписки увеличен на 30 дней.", url: "/?sub=1", created_at: minutesAgo(30), read: false },
    { id: 17, event_type: "SubscriptionChangedEvent", title: "Тариф изменён", body: "Подключение остаётся прежним, ничего настраивать не нужно.", url: "/?sub=1", created_at: minutesAgo(60), read: false },
    { id: 16, event_type: "SubscriptionAddOnGrantedEvent", title: "Дополнение активировано", body: "К подписке добавлено 50 ГБ трафика.", url: "/?sub=1", created_at: minutesAgo(90), read: true },
    { id: 15, event_type: "SubscriptionGrantedEvent", title: "Подписка выдана", body: "Доступ открыт на 30 дней. Подключите устройство, чтобы начать пользоваться.", url: "/?sub=1", created_at: minutesAgo(120), read: true },
    { id: 14, event_type: "TransactionRefundedEvent", title: "Платёж возвращён", body: "299 ₽ вернутся тем же способом, которым вы платили.", url: "/profile/payments", created_at: minutesAgo(150), read: true },
    { id: 13, event_type: "TransactionPartiallyRefundedEvent", title: "Частичный возврат", body: "Часть платежа, 100 ₽, вернётся тем же способом, которым вы платили.", url: "/profile/payments", created_at: minutesAgo(180), read: true },
    { id: 12, event_type: "PaidOrderNotFulfilledEvent", title: "Выдача задерживается", body: "Оплата 299 ₽ получена, но подписка выдаётся дольше обычного. Мы уже разбираемся; если она скоро не появится, напишите в поддержку.", url: "/profile/payments", created_at: minutesAgo(210), read: true },
    { id: 11, event_type: "SubscriptionExpiringEvent", title: "Подписка скоро закончится", body: "Доступ сохранится ещё 3 дня. Продлите подписку, чтобы не потерять его.", url: "/?sub=1&renew=1", created_at: minutesAgo(240), read: true },
    { id: 10, event_type: "SubscriptionExpiredEvent", title: "Подписка закончилась", body: "Продлите подписку, чтобы вернуть доступ.", url: "/?sub=1&renew=1", created_at: minutesAgo(270), read: true },
    { id: 9, event_type: "SubscriptionTrafficThresholdEvent", title: "Трафик на исходе", body: "Продлите подписку, чтобы не потерять доступ.", url: "/?sub=1&renew=1", created_at: minutesAgo(300), read: true },
    { id: 8, event_type: "SubscriptionTrafficLimitedEvent", title: "Трафик закончился", body: "Продлите подписку, чтобы вернуть доступ.", url: "/?sub=1&renew=1", created_at: minutesAgo(330), read: true },
    { id: 7, event_type: "SubscriptionNotConnectedEvent", title: "Пора подключиться", body: "Вы оформили подписку 5 ч назад, но ещё ни разу ею не воспользовались. Настройка займёт пару минут.", url: "/subscription/1/connect", created_at: minutesAgo(360), read: true },
    { id: 6, event_type: "TorrentBlockerReportEvent", title: "Торренты запрещены", body: "Торрент-трафик через VPN заблокирован. При повторных нарушениях доступ может быть ограничен.", url: "/?sub=1", created_at: minutesAgo(390), read: true },
    { id: 5, event_type: "CabinetNewDeviceSignInEvent", title: "Новый вход", body: "В кабинет вошли с 1.2.3.4 (Firefox). Если это были не вы — выйдите на всех других устройствах и напишите в поддержку.", url: "/profile?signout=others", created_at: minutesAgo(420), read: true },
    { id: 4, event_type: "AccountsMergedEvent", title: "Аккаунты объединены", body: "Подписки, платежи и способы входа другого аккаунта теперь здесь. Если это были не вы — напишите в поддержку.", url: "/profile?support=1", created_at: minutesAgo(450), read: true },
    { id: 3, event_type: "ReferralRewardIssuedEvent", title: "Награда за друга", body: "Вам начислено 3 бонусных дня — спасибо, что пригласили!", url: "/invite/friends", created_at: minutesAgo(480), read: true },
    { id: 2, event_type: "InviteeRewardIssuedEvent", title: "Приветственный бонус", body: "Вам начислено 3 бонусных дня за регистрацию по приглашению.", url: "/profile", created_at: minutesAgo(510), read: true },
    { id: 1, event_type: "PromocodeDiscountExpiringEvent", title: "Скидка скоро сгорит", body: "10% по промокоду SALE действуют ещё 1 ч. Успейте оформить покупку.", url: "/purchase", created_at: minutesAgo(540), read: true },
  ].map((item) => ({ ...item, read: item.read || notificationsRead }));
const pushSubscriptions: { id: number; endpoint: string; user_agent: string | null; created_at: string; last_seen_at: string | null }[] = [];
let pushIssued = 0;

// long enough to scroll the document dialog
const longDoc = (name: string) =>
  `# ${name}\n\n` +
  Array.from(
    { length: 8 },
    (_, i) =>
      `## ${i + 1}. Section\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.\n\n- First point of the section\n- Second point, with a [link](https://example.com)\n- Third point\n\nDuis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.`,
  ).join("\n\n");

// the shipped consent template, placeholders as the shop owner sees them
const CONSENT_BODY = "Нажимая кнопку «Даю согласие» под этим документом, я свободно, своей волей и в своём интересе даю {Исполнитель}, ИНН {ИНН}, адрес: {адрес} (далее — Оператор) согласие на обработку моих персональных данных в сервисе {Название сервиса}.\n\n## 1. Цели обработки\n\n- регистрация и вход в бот и личный кабинет;\n- выдача, продление и обслуживание подписки;\n- приём оплаты и возвраты;\n- ответы на обращения в поддержку;\n- защита сервиса от злоупотреблений;\n- отправка сервисных уведомлений.\n\n## 2. Какие данные обрабатываются\n\n- Telegram ID, имя, имя пользователя и язык интерфейса;\n- адрес электронной почты, если он указан;\n- данные входа через внешние сервисы авторизации;\n- IP-адрес, сведения о браузере и устройстве, время последней активности;\n- источник перехода в сервис: ссылка, рекламные метки;\n- идентификаторы и названия устройств, подключённых к подписке;\n- история покупок и операций, реферальные связи, идентификатор сохранённого способа оплаты.\n\n## 3. Действия с данными\n\nСбор, запись, систематизация, накопление, хранение, уточнение, извлечение, использование, передача лицам из раздела 4, блокирование, удаление и уничтожение — с использованием средств автоматизации.\n\n## 4. Кому передаются данные\n\nПлатёжным системам, почтовому сервису, хостинг-провайдеру и Telegram — только в объёме, нужном для целей из раздела 1: {перечень получателей и стран}.\n\n## 5. Срок и отзыв\n\nСогласие действует, пока существует аккаунт, или до отзыва. Отозвать его можно, написав на {контакты}. После отзыва Оператор прекращает обработку и удаляет данные, кроме тех, которые обязан хранить по закону; пользоваться сервисом без согласия нельзя.\n";

// the re-acceptance gate's steps, as the server sends them: the documents, then the consent
let legalStep = 0;
const legalSteps = () => [
  [
    { kind: "USER_AGREEMENT", title: "Пользовательское соглашение", body: longDoc("Terms"), revision_id: 2, created_at: "2026-10-20T10:00:00Z" },
    { kind: "PRIVACY_POLICY", title: "Политика конфиденциальности", body: longDoc("Privacy"), revision_id: 3, created_at: "2026-10-20T10:00:00Z" },
  ],
  [
    { kind: "PERSONAL_DATA_CONSENT", title: "Согласие на обработку персональных данных", body: CONSENT_BODY, revision_id: 4, created_at: "2026-12-17T10:00:00Z" },
  ],
];
const pendingLegal = () => {
  const items = scenario.legalPending ? (legalSteps()[legalStep] ?? []) : [];
  return { items, total: items.length, is_update: false };
};

export const handlers = [
  // first: falls through (returns nothing) unless the scenario breaks requests; sign-in and the documents stay up,
  // so the cabinet still opens onto its error cards
  http.all(`${API}/*`, ({ request }) => {
    const path = new URL(request.url).pathname;
    if (scenario.restricted && !/\/(auth|legal|appearance)\//.test(path)) {
      return apiError(403, "ACCESS_RESTRICTED", "The service is temporarily closed");
    }
    if (scenario.failRequests === "none" || /\/(auth|legal)\//.test(path)) return;
    return scenario.failRequests === "network" ? HttpResponse.error() : apiError(500, "INTERNAL", "Mock failure");
  }),
  http.get(`${API}/auth/methods`, () =>
    HttpResponse.json({
      telegram_webapp: true,
      telegram_deeplink: !scenario.miniAppOnly,
      email: !scenario.miniAppOnly,
      oauth: scenario.miniAppOnly ? [] : ["telegram", "google", "yandex"],
      allowed_email_domains: ["gmail.com", "yandex.ru", "mail.ru"],
      captcha: null,
      bot_username: "mock_bot",
      email_required: scenario.emailRequired && !scenario.miniAppOnly,
    }),
  ),

  http.post(`${API}/auth/telegram`, async ({ request }) => {
    const { init_data } = (await request.json()) as { init_data?: string };
    if (!init_data) return apiError(401, "INVALID_INIT_DATA", "Invalid init data");
    me = { ...me, telegram_id: 100500 };
    return signedIn();
  }),

  http.post(`${API}/auth/email/code`, () => new HttpResponse(null, { status: 204 })),

  http.post(`${API}/auth/email/verify`, async ({ request }) => {
    const { email, code } = (await request.json()) as { email: string; code: string };
    if (code !== MOCK_CODE) return apiError(401, "EMAIL_CODE_INVALID", "Invalid code");
    me = { ...me, email };
    return signedIn();
  }),

  http.post(`${API}/auth/oauth/:provider/authorize`, ({ params }) => {
    // skip the provider: straight back to our callback
    const url = new URL(`/login/callback/${String(params.provider)}`, window.location.origin);
    url.searchParams.set("code", "mock-code");
    url.searchParams.set("state", "mock-state");
    return HttpResponse.json({ url: url.toString() });
  }),

  http.post(`${API}/auth/oauth/:provider/callback`, () => signedIn()),

  http.post(`${API}/auth/telegram/deeplink`, () => {
    botSignInPolls = 0;
    return HttpResponse.json({
      bot_url: `https://t.me/mock_bot?start=webauth_${MOCK_SIGNIN_START}`,
      token: MOCK_SIGNIN_START,
      expires_in: 300,
    });
  }),

  // the third poll finds the bot confirmed
  http.post(`${API}/auth/telegram/actions/check`, async ({ request }) => {
    const { token } = (await request.json()) as { token: string };
    if (token !== MOCK_SIGNIN_START) return apiError(401, "DEEPLINK_EXPIRED", "The sign-in link has expired");
    botSignInPolls += 1;
    if (botSignInPolls < 3) return HttpResponse.json({ session: null });
    me = { ...me, telegram_id: 100500 };
    const response = signedIn();
    return HttpResponse.json({ session: await response.json() }, { headers: response.headers });
  }),

  // open /login/bot#token=mock_signin_token_0123456789 to play the bot's button; spent once per browser
  // (localStorage, so a reload or a new tab can't reuse it), clear localStorage to reset
  http.post(`${API}/auth/telegram/signin`, async ({ request }) => {
    const { token } = (await request.json()) as { token: string };
    if (token !== MOCK_BOT_TOKEN || localStorage.getItem(BOT_TOKEN_SPENT_KEY)) {
      return apiError(401, "DEEPLINK_EXPIRED", "The sign-in link has expired");
    }
    localStorage.setItem(BOT_TOKEN_SPENT_KEY, "1");
    me = { ...me, telegram_id: 100500 };
    return signedIn();
  }),

  http.post(`${API}/auth/refresh`, ({ request }) => {
    // the backend's order: no refresh cookie first, then the csrf check
    if (!hasSession()) return apiError(401, "REFRESH_TOKEN_MISSING", "No refresh token");
    if (request.headers.get("X-Csrf-Token") !== MOCK_CSRF) return apiError(403, "CSRF_FAILED", "CSRF check failed");
    return signedIn();
  }),

  // "bad" stands for a forged or truncated link
  http.get(`${API}/legal/documents`, ({ request }) => {
    const ru = new URL(request.url).searchParams.get("locale") === "ru";
    const items = [
      { kind: "USER_AGREEMENT", title: ru ? "Пользовательское соглашение" : "User agreement", body: longDoc("Terms"), revision_id: 1 },
      { kind: "PRIVACY_POLICY", title: ru ? "Политика конфиденциальности" : "Privacy policy", body: longDoc("Privacy"), revision_id: 1 },
      { kind: "OFFER", title: ru ? "Оферта" : "Offer", body: longDoc("Offer"), revision_id: 1 },
    ];
    return HttpResponse.json({ items, total: items.length });
  }),

  http.get(`${API}/cabinet/legal/pending`, () => HttpResponse.json(pendingLegal())),
  http.post(`${API}/cabinet/legal/actions/accept`, () => {
    legalStep += 1;
    return HttpResponse.json(pendingLegal());
  }),

  http.post(`${API}/unsubscribe`, ({ request }) =>
    new URL(request.url).searchParams.get("token") === "bad"
      ? apiError(400, "UNSUBSCRIBE_TOKEN_INVALID", "Invalid unsubscribe token")
      : new HttpResponse(null, { status: 204 }),
  ),

  http.post(`${API}/auth/sessions/actions/revoke-others`, () => new HttpResponse(null, { status: 204 })),

  http.post(`${API}/auth/logout`, () => {
    setSession(false);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/users/me`, ({ request }) => {
    if (!request.headers.get("Authorization")?.startsWith("Bearer mock-access-")) {
      return apiError(401, "UNAUTHORIZED", "Not authenticated");
    }
    return HttpResponse.json(me);
  }),

  http.get(`${API}/appearance/:target`, () =>
    HttpResponse.json({
      brand_name: null,
      primary_color: null,
      shader_base: null,
      shader_tones: null,
      shader_enabled: true,
      background_mode: "ANIMATED",
      theme_colors: {},
      custom_css: null,
      snow_enabled: false,
      snow_drifts_enabled: false,
      has_logo: false,
      has_favicon: false,
    }),
  ),

  http.get(
    `${API}/shop/public-settings`,
    ({ request }) =>
      unauthorized(request) ??
      HttpResponse.json({
        max_active_subscriptions: scenario.maxActive,
        device_single_reset_enabled: scenario.deviceReset,
        device_all_reset_enabled: scenario.deviceReset,
        device_all_reset_changes_link: true,
        link_reset_enabled: true,
        referral_reset_enabled: true,
        bot_username: "mock_bot",
        channel_url: "https://t.me/mock_channel",
        support_telegram: "mock_support",
        support_url: "https://example.com/support",
        payments_enabled: scenario.paymentsEnabled,
      }),
  ),

  // zero-session, like the backend's; the external_squad param is ignored
  http.get(`${API}/shop/connect-guide`, () =>
    HttpResponse.json(scenario.connectGuide ? connectGuide : { platforms: [] }),
  ),

  http.get(`${API}/subscriptions/me`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const items = await Promise.all(subscriptions.map(async (sub) => ({ ...sub, paused_by_channel_leave: false, connect_signature: await mockSignature(sub.url) })));
    return HttpResponse.json({ items, total: items.length });
  }),

  http.post(`${API}/shop/connect-guide/verify`, async ({ request }) => {
    const { digest, signature } = (await request.json()) as { digest: string; signature: string };
    return HttpResponse.json({ valid: digest === signature });
  }),

  http.get(
    `${API}/subscriptions/me/trial`,
    ({ request }) =>
      unauthorized(request) ??
      HttpResponse.json({
        is_available: trialAvailable,
        plan_id: TRIAL_PLAN.id,
        plan_name: TRIAL_PLAN.name,
        duration_days: 3,
        is_free: !scenario.trialPaid,
        price: scenario.trialPaid ? "49.00" : "0",
        currency: "RUB",
        prices: TRIAL_PLAN.durations[0].prices,
      }),
  ),

  http.post(`${API}/subscriptions/me/actions/activate-trial`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    if (!trialAvailable) return apiError(409, "TRIAL_NOT_AVAILABLE", "Trial is not available");
    trialAvailable = false;
    const created: MockSubscription = {
      id: nextSubscriptionId++,
      status: "ACTIVE",
      is_trial: true,
      expire_at: daysFromNow(3),
      url: "https://sub.example.com/trial",
      effective_traffic_limit: 5,
      effective_device_limit: 1,
      traffic_limit_strategy: "NO_RESET",
      plan_name: "Пробный",
      plan_id: 0,
      ...soldTerms(5, 1),
      used_traffic: 0,
      link_reset_at: null,
    };
    subscriptions = [...subscriptions, created];
    devices[created.id] = [];
    return HttpResponse.json({ ...created, paused_by_channel_leave: false, connect_signature: await mockSignature(created.url) }, { status: 201 });
  }),

  http.get(`${API}/subscriptions/me/:id/devices`, ({ request, params }) => {
    const list = devices[Number(params.id)] ?? [];
    return unauthorized(request) ?? HttpResponse.json({ items: list, total: list.length });
  }),

  http.delete(`${API}/subscriptions/me/:id/devices/:hwid`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const id = Number(params.id);
    devices[id] = (devices[id] ?? []).filter((d) => d.hwid !== params.hwid);
    return new HttpResponse(null, { status: 204 });
  }),

  http.put(`${API}/subscriptions/me/:id/devices/:hwid/name`, async ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { name } = (await request.json()) as { name: string };
    const target = devices[Number(params.id)]?.find((d) => d.hwid === params.hwid);
    if (target) target.name = name;
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete(`${API}/subscriptions/me/:id/devices/:hwid/name`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const target = devices[Number(params.id)]?.find((d) => d.hwid === params.hwid);
    if (target) target.name = null;
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/subscriptions/me/:id/devices/bulk/delete`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    devices[Number(params.id)] = [];
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/subscriptions/me/:id/actions/reissue`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const id = Number(params.id);
    subscriptions = subscriptions.map((sub) =>
      sub.id === id
        ? {
            ...sub,
            url: `${sub.url.split("?")[0]}?r=${Date.now()}`,
            link_reset_at: new Date().toISOString(),
          }
        : sub,
    );
    devices[id] = [];
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(
    `${API}/plans/catalog`,
    ({ request }) =>
      unauthorized(request) ??
      HttpResponse.json({
        items: catalog,
        total: catalog.length,
        anchor_currency: "RUB",
      }),
  ),

  http.get(
    `${API}/checkout/methods`,
    ({ request }) =>
      unauthorized(request) ??
      HttpResponse.json({
        items: [
          ...(["SBP", "BANK_CARD"] as const).map((method) => ({
            gateway_type: "YOOKASSA",
            currency: "RUB",
            method,
            name: method === "SBP" ? "СБП" : "Банковская карта",
            requires_email: true,
            asks_email: true,
            recurring_available: true,
            recurring_required: false,
            is_recommended: method === "SBP",
          })),
          { gateway_type: "ROBOKASSA", currency: "RUB", requires_email: false, asks_email: true },
          {
            gateway_type: "TELEGRAM_STARS",
            currency: "XTR",
            requires_email: false,
            asks_email: true,
          },
        ],
        saved_methods: savedCards.map(({ id, kind, last4, expiry_month, expiry_year }) => ({
          saved_method_id: id,
          kind,
          last4,
          expiry_month,
          expiry_year,
          gateway_type: "YOOKASSA",
          currency: "RUB",
          payment_method: "BANK_CARD",
          requires_email: true,
          asks_email: true,
          recurring_available: true,
          recurring_required: false,
        })),
      }),
  ),

  http.post(`${API}/checkout/recurring-terms`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const body = (await request.json()) as { gateway_type: string; duration_days: number };
    if (body.gateway_type !== "YOOKASSA") return HttpResponse.json({ terms: null });
    return HttpResponse.json({ terms: mockRecurringTerms(body.duration_days) });
  }),
  http.get(`${API}/subscriptions/me/:id/auto-renew`, ({ request, params }) =>
    unauthorized(request) ?? HttpResponse.json(autoRenewState(Number(params.id))),
  ),
  http.put(`${API}/subscriptions/me/:id/auto-renew`, async ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const body = (await request.json()) as { enabled: boolean };
    autoRenew.set(Number(params.id), body.enabled);
    return HttpResponse.json(autoRenewState(Number(params.id)));
  }),
  http.post(`${API}/checkout/quote`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const body = (await request.json()) as {
      plan_id: number;
      duration_days: number;
      currency: string;
      gateway_type?: string;
    };
    const price = [...catalog, TRIAL_PLAN]
      .find((p) => p.id === body.plan_id)
      ?.durations.find((d) => d.days === body.duration_days)
      ?.prices.find((p) => p.currency === body.currency)?.price;
    if (!price) return apiError(404, "PLAN_NOT_FOUND", "Plan not found");
    const base = Number(price);
    const promo = PROMO[body.plan_id] ?? 0;
    const discounted = Number((base * (1 - promo / 100) * (1 - PERSONAL_DISCOUNT / 100)).toFixed(2));
    // Robokassa takes no less than 700 ₽: a cheap plan shows the gateway's minimum
    const final = body.gateway_type === "ROBOKASSA" ? Math.max(discounted, 700) : discounted;
    return HttpResponse.json({
      base_price: price,
      change_credit: "0",
      change_credit_days: 0,
      plan_discount_percent: promo,
      discount_percent: PERSONAL_DISCOUNT,
      discount_source: "PERSONAL",
      final_price: final.toFixed(2),
      currency: body.currency,
      min_amount_raise: (final - discounted).toFixed(2),
    });
  }),

  http.post(`${API}/checkout/waitlist`, ({ request }) => unauthorized(request) ?? new HttpResponse(null, { status: 204 })),

  http.post(`${API}/checkout`, async ({ request }) => {
    if (!scenario.paymentsEnabled) return apiError(403, "PAYMENTS_DISABLED", "Payments are disabled");
    const denied = unauthorized(request);
    if (denied) return denied;
    const body = (await request.json()) as MockOrder["body"];
    // a trial is replaced by a NEW purchase, never renewed or changed
    if (body.purchase_type !== "NEW" && subscriptions.some((s) => s.id === body.target_subscription_id && s.is_trial)) {
      return apiError(400, "TRIAL_NOT_RENEWABLE", "Cannot renew or change a trial");
    }
    const orderId = nextOrderId++;
    orders[orderId] = { polls: 0, body };
    saveOrders();
    const url = new URL("/payment/result", window.location.origin);
    url.searchParams.set("order_id", String(orderId));
    const confirmation_url = body.saved_method_id ? null : url.toString();
    return HttpResponse.json({ order_id: orderId, confirmation_url }, { status: 201 });
  }),

  http.get(
    `${API}/saved-methods/me`,
    ({ request }) => unauthorized(request) ?? HttpResponse.json({ items: savedCards, total: savedCards.length }),
  ),
  http.delete(`${API}/saved-methods/me/:id`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    savedCards = savedCards.filter((card) => card.id !== Number(params.id));
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/users/me/identities`, ({ request }) => unauthorized(request) ?? HttpResponse.json({ items: identities })),

  // linking: google links, yandex finds another account to merge; email code 000000
  http.post(`${API}/users/me/identities/oauth/:provider/authorize`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const url = new URL(`/login/callback/${String(params.provider)}`, window.location.origin);
    url.searchParams.set("code", "mock-code");
    url.searchParams.set("state", crypto.randomUUID());
    return HttpResponse.json({ url: url.toString() });
  }),

  http.post(`${API}/users/me/identities/oauth/:provider/callback`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    if (params.provider !== "yandex") return linked("GOOGLE", "dev@gmail.com");
    return HttpResponse.json({
      status: "merge_required",
      merge_token: "mock-merge-token",
      expires_in: 600,
      other: {
        subscriptions: 2,
        transactions: 5,
        referrals: 1,
        identities: [{ kind: "YANDEX", linked: true, label: "ivan@yandex.ru", editable: true }],
      },
    });
  }),

  http.post(
    `${API}/users/me/identities/email/code`,
    ({ request }) => unauthorized(request) ?? new HttpResponse(null, { status: 204 }),
  ),

  http.post(`${API}/users/me/identities/email/verify`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { email, code } = (await request.json()) as { email: string; code: string };
    // link errors come as 400: a 401 would read as a dead session
    if (code !== MOCK_CODE) return apiError(400, "EMAIL_CODE_INVALID", "Wrong code");
    return linked("EMAIL", email);
  }),

  http.post(`${API}/users/me/identities/telegram/deeplink`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    return HttpResponse.json({
      bot_url: `https://t.me/mock_bot?start=webauth_${MOCK_LINK_TOKEN}`,
      token: MOCK_LINK_TOKEN,
      expires_in: 300,
    });
  }),

  // the second poll finds the bot confirmed
  http.post(`${API}/users/me/identities/telegram/actions/check`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { token } = (await request.json()) as { token: string };
    if (token !== MOCK_LINK_TOKEN) return apiError(400, "DEEPLINK_EXPIRED", "The link request has expired");
    telegramLinkPolls += 1;
    if (telegramLinkPolls % 2 === 1) return HttpResponse.json({ result: null });
    const response = linked("TELEGRAM", "@dev");
    return HttpResponse.json({ result: await response.json() });
  }),

  http.post(`${API}/users/me/merge`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { merge_token } = (await request.json()) as { merge_token: string };
    if (merge_token !== "mock-merge-token") return apiError(409, "MERGE_TOKEN_INVALID", "Merge token is invalid");
    me = { ...me, points: (Number(me.points) + 30).toFixed(2) };
    Object.assign(identities.find((i) => i.kind === "YANDEX")!, { linked: true, label: "ivan@yandex.ru" });
    return HttpResponse.json(me);
  }),

  http.delete(`${API}/users/me/identities/:kind`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const identity = identities.find((i) => i.kind === String(params.kind).toUpperCase());
    if (!identity?.linked) return new HttpResponse(null, { status: 204 });
    if (identities.filter((i) => i.linked).length <= 1) {
      return apiError(409, "LAST_SIGN_IN_METHOD", "Can't unlink the last sign-in method");
    }
    Object.assign(identity, { linked: false, label: null });
    return new HttpResponse(null, { status: 204 });
  }),

  http.patch(`${API}/users/me`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    me = { ...me, ...((await request.json()) as object) };
    return HttpResponse.json(me);
  }),

  http.get(`${API}/transactions/me`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const params = new URL(request.url).searchParams;
    const page = Number(params.get("page") ?? 1);
    const pageSize = Number(params.get("page_size") ?? 20);
    return HttpResponse.json({
      items: historyTransactions.slice((page - 1) * pageSize, page * pageSize),
      total: historyTransactions.length,
      page,
      page_size: pageSize,
    });
  }),

  http.get(`${API}/transactions/me/:id`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const id = Number(params.id);
    const order = orders[id];
    if (!order) return apiError(404, "PAYMENT_ORDER_NOT_FOUND", "Transaction not found");
    order.polls += 1;
    saveOrders();
    const plan = catalog.find((p) => p.id === order.body.plan_id);
    const price =
      plan?.durations
        .find((d) => d.days === order.body.duration_days)
        ?.prices.find((p) => p.currency === order.body.currency)?.price ?? "0";
    return HttpResponse.json({
      id,
      status: order.polls >= 2 ? scenario.paymentOutcome : "PENDING",
      final_price: (Number(price) * (1 - PERSONAL_DISCOUNT / 100)).toFixed(2),
      base_price: price,
      change_credit: "0",
      plan_discount_percent: 0,
      discount_percent: PERSONAL_DISCOUNT,
      discount_source: PERSONAL_DISCOUNT > 0 ? "PERSONAL" : "NONE",
      currency: order.body.currency,
      purchase_type: order.body.purchase_type,
      gateway_type: order.body.gateway_type,
      payment_method: order.body.payment_method ?? null,
      plan_name: plan?.name ?? "",
      duration_days: order.body.duration_days,
      created_at: new Date().toISOString(),
      plan_id: order.body.plan_id,
      target_subscription_id: order.body.target_subscription_id ?? null,
    });
  }),

  http.get(`${API}/referrals/me`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    return HttpResponse.json(referral);
  }),

  // eight invitees to match the counts: five on level 1, two on level 2, one on level 3, some of them paying
  http.get(`${API}/referrals/me/invited`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    if (scenario.referralEmpty) return HttpResponse.json({ items: [], total: 0 });
    const names = ["Анна", "Максим", "Ольга К.", "Дмитрий", "Sofia", "Игорь", "Катя", "Лев"];
    const items = names.map((name, i) => ({
      name,
      level: i < 5 ? 1 : i < 7 ? 2 : 3,
      created_at: daysFromNow(-(i * 9 + 2)),
      reward_amounts: i % 3 === 0 ? { POINTS: String(49 - i * 4) } : i === 4 ? { EXTRA_DAYS: "3" } : {},
    }));
    return HttpResponse.json({ items, total: items.length });
  }),

  // the backend's rule: no trial, disabled or deleted one, nor an inactive one whose traffic never comes back
  http.get(`${API}/referrals/me/redeem-targets`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const spentForGood = (s: MockSubscription) =>
      s.traffic_limit_strategy === "NO_RESET" &&
      s.effective_traffic_limit > 0 &&
      (s.used_traffic ?? 0) >= s.effective_traffic_limit * GB;
    const ids = subscriptions
      .filter((s) => !s.is_trial && s.status !== "DISABLED" && s.status !== "DELETED")
      .filter((s) => s.status === "ACTIVE" || !spentForGood(s))
      .map((s) => s.id);
    return HttpResponse.json({ subscription_ids: ids });
  }),

  http.get(`${API}/notifications/me`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    if (scenario.feed === "error") return apiError(500, "INTERNAL", "Mock failure");
    // the unread count follows what mark-read did; the items keep their flags only until the next load
    const items = scenario.feed === "empty" || notificationsCleared ? [] : notificationItems();
    return HttpResponse.json({ items, unread_count: items.filter((i) => !i.read).length });
  }),

  http.post(`${API}/notifications/me/actions/clear`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    notificationsCleared = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/notifications/me/actions/mark-read`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    notificationsRead = true;
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/notifications/me/push/public-key`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    return HttpResponse.json({ public_key: scenario.pushConfigured ? MOCK_VAPID_KEY : null });
  }),

  http.get(`${API}/notifications/me/push-subscriptions`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    return HttpResponse.json({ items: pushSubscriptions, total: pushSubscriptions.length });
  }),

  http.post(`${API}/notifications/me/push-subscriptions`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { endpoint } = (await request.json()) as { endpoint: string };
    const known = pushSubscriptions.find((s) => s.endpoint === endpoint);
    if (known) return HttpResponse.json(known);
    pushIssued += 1;
    const created = { id: pushIssued, endpoint, user_agent: navigator.userAgent, created_at: new Date().toISOString(), last_seen_at: null };
    pushSubscriptions.push(created);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.delete(`${API}/notifications/me/push-subscriptions/:id`, ({ request, params }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const index = pushSubscriptions.findIndex((s) => s.id === Number(params.id));
    if (index < 0) return apiError(404, "NOT_FOUND", "Not found");
    pushSubscriptions.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${API}/referrals/me/invites`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    return HttpResponse.json({ items: invites, total: invites.length });
  }),

  http.post(`${API}/referrals/me/invites`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    if (invites.length >= referral.program.invite_max_active) {
      return HttpResponse.json({ detail: "Too many live referral links", code: "REFERRAL_INVITE_LIMIT" }, { status: 409 });
    }
    const invite = newInvite();
    invites.push(invite);
    return HttpResponse.json(invite, { status: 201 });
  }),

  // a ?ref= of "DEAD" plays a spent one-time link on the login page
  http.get(`${API}/referrals/links/:code`, ({ params }) => HttpResponse.json({ valid: params.code !== "DEAD" })),

  http.post(`${API}/referrals/me/actions/reset-code`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    referral.referral_code = Math.random().toString(36).slice(2, 10).toUpperCase();
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${API}/referrals/me/actions/redeem-days`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { subscription_id, days } = (await request.json()) as { subscription_id: number; days: number };
    const sub = subscriptions.find((s) => s.id === subscription_id);
    if (!sub) return apiError(404, "TARGET_SUBSCRIPTION_NOT_OWNED", "Not found");
    if (days > referral.bonus_days) return apiError(400, "BONUS_DAYS_INSUFFICIENT", "Not enough");
    referral.bonus_days -= days;
    sub.expire_at = new Date(new Date(sub.expire_at).getTime() + days * DAY).toISOString();
    return HttpResponse.json({ subscription_id, expire_at: sub.expire_at, bonus_days: referral.bonus_days, pending: false });
  }),

  // NEEDSUB gives days: the backend's rule keeps a trial out and takes an active one (an expired one with traffic left too)
  http.get(`${API}/promocodes/targets`, ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const code = (new URL(request.url).searchParams.get("code") ?? "").trim().toUpperCase();
    if (code !== "NEEDSUB") return HttpResponse.json({ subscription_ids: [] });
    const ids = subscriptions.filter((s) => !s.is_trial && s.status === "ACTIVE").map((s) => s.id);
    return HttpResponse.json({ subscription_ids: ids });
  }),

  http.post(`${API}/promocodes/activations`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { code, target_subscription_id } = (await request.json()) as {
      code: string;
      target_subscription_id?: number;
    };
    const upper = code.trim().toUpperCase();
    if (upper === "NEEDSUB" && target_subscription_id === undefined) {
      return apiError(400, "TARGET_SUBSCRIPTION_REQUIRED", "Choose a subscription");
    }
    if (upper !== "PROMO" && upper !== "NEEDSUB") return apiError(404, "PROMOCODE_NOT_FOUND", "Promocode not found");
    return HttpResponse.json(
      {
        code: upper,
        reward_type: "DURATION",
        reward: 7,
        reward_duration_days: 7,
      },
      { status: 201 },
    );
  }),

  // ?promo=PROMO applies at once, ?promo=NEEDSUB asks which subscription, anything else is unknown
  http.post(`${API}/promocodes/actions/activate-by-link`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const upper = ((await request.json()) as { code: string }).code.trim().toUpperCase();
    if (upper !== "PROMO" && upper !== "NEEDSUB") return apiError(404, "PROMOCODE_NOT_FOUND", "Promocode not found");
    const promocode = { code: upper, reward_type: "DURATION", reward: 7, reward_duration_days: 7, reward_plan_id: null, reward_addon_id: null };
    return HttpResponse.json({ outcome: upper === "PROMO" ? "ACTIVATED" : "CHOOSE_TARGET", promocode });
  }),

  // ?ad=promo carries the PROMO promocode; any other ad link carries none
  http.post(`${API}/advertising/links/actions/activate-promocode`, async ({ request }) => {
    const denied = unauthorized(request);
    if (denied) return denied;
    const { code } = (await request.json()) as { code: string };
    if (code !== "promo") return HttpResponse.json({ outcome: null, promocode: null });
    const promocode = { code: "PROMO", reward_type: "DURATION", reward: 7, reward_duration_days: 7, reward_plan_id: null, reward_addon_id: null };
    return HttpResponse.json({ outcome: "ACTIVATED", promocode });
  }),
];
