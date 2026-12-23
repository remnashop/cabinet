import { describe, expect, it } from "vitest";

import type { ConnectGuide, ConnectStep } from "./api";
import { buildDeepLink, catalogBuilds, decodeHop, detectPlatform, encodeHop, guideSteps, linkDigest, pickText } from "./lib";

const guide: ConnectGuide = {
  platforms: [
    {
      id: "ios",
      apps: [
        {
          id: "happ",
          name: "Happ",
          featured: true,
          steps: [
            {
              title: { en: "Add" },
              body: null,
              icon: "plus",
              buttons: [
                { kind: "deep_link", label: { en: "Add" }, template: "happ://add/{{SUBSCRIPTION_LINK}}", encode: "raw" },
                {
                  kind: "deep_link",
                  label: { en: "Add" },
                  template: "clash://install-config?url={{SUBSCRIPTION_LINK}}",
                  encode: "component",
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const SUB = "https://sub.example.com/abc?x=1";
const SIG = "A".repeat(43);

describe("deep links", () => {
  it("substitutes the link raw or percent-encoded", () => {
    expect(buildDeepLink("happ://add/{{SUBSCRIPTION_LINK}}", "raw", SUB)).toBe(`happ://add/${SUB}`);
    expect(buildDeepLink("clash://install-config?url={{SUBSCRIPTION_LINK}}", "component", SUB)).toBe(
      `clash://install-config?url=${encodeURIComponent(SUB)}`,
    );
  });

  it("accepts only what a catalog button builds from that https link", () => {
    const hop = (link: string, sub = SUB) => ({ link, sub, sig: SIG });
    expect(catalogBuilds(guide, hop(`happ://add/${SUB}`))).toBe(true);
    expect(catalogBuilds(guide, hop(`clash://install-config?url=${encodeURIComponent(SUB)}`))).toBe(true);
    // the link must be built from the subscription the signature is checked for, not another one
    expect(catalogBuilds(guide, hop("happ://add/https://evil.example/sub"))).toBe(false);
    expect(catalogBuilds(guide, hop("happ://add/http://evil.example", "http://evil.example"))).toBe(false);
    expect(catalogBuilds(guide, hop("javascript:alert(1)"))).toBe(false);
    expect(catalogBuilds(guide, hop(`other://add/${SUB}`))).toBe(false);
    expect(catalogBuilds({ platforms: [] }, hop(`happ://add/${SUB}`))).toBe(false);
  });

  it("round-trips the hop fragment and refuses a malformed one", () => {
    const hop = { link: `clash://install-config?url=${encodeURIComponent(SUB)}`, sub: SUB, sig: SIG };
    expect(decodeHop(encodeHop(hop))).toEqual(hop);
    expect(encodeHop(hop)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeHop("%%%")).toBeNull();
    expect(decodeHop(encodeHop({ ...hop, sig: "short" }))).toBeNull();
  });

  it("carries an optional squad and refuses a malformed one", () => {
    const hop = { link: "clash://x", sub: SUB, sig: SIG };
    const squad = "0b1f6d3e-8c2a-4d5e-9f10-a1b2c3d4e5f6";
    expect(decodeHop(encodeHop({ ...hop, squad }))).toEqual({ ...hop, squad });
    expect(decodeHop(encodeHop(hop))?.squad).toBeUndefined();
    expect(decodeHop(encodeHop({ ...hop, squad: "not-a-uuid" }))).toBeNull();
    expect(decodeHop(encodeHop({ ...hop, squad: 5 as unknown as string }))).toBeNull();
  });

  it("digests the link as the backend does: SHA-256, unpadded base64url", async () => {
    expect(await linkDigest("abc")).toBe("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
  });
});

describe("guideSteps", () => {
  const step = (...buttons: ConnectStep["buttons"]): ConnectStep => ({ title: { en: "s" }, body: null, icon: "info", buttons });
  const store = { kind: "external" as const, label: { en: "Get" }, url: "https://apps.example" };
  const open = { kind: "deep_link" as const, label: { en: "Add" }, template: "app://{{SUBSCRIPTION_LINK}}", encode: "raw" as const };
  const own = step({ kind: "copy_link", label: { en: "Copy" } });
  const [get, add, both, text, done] = [step(store), step(open), step(store, open), step(), step()];
  const kinds = (steps: ConnectStep[]) => guideSteps(steps, own, done).map((s) => s.kind);

  it("keeps every step of the guide, in order", () => {
    const steps = [get, text, add, text, text];
    expect(guideSteps(steps, own, done).map((s) => s.step)).toEqual(steps);
    expect(kinds(steps)).toEqual(["install", "text", "add", "text", "text"]);
  });

  it("does not take a link after the adding for an install", () => {
    expect(kinds([get, add, get])).toEqual(["install", "add", "text"]);
  });

  it("adds where a step has both a store and an app link", () => {
    expect(guideSteps([both, text], own, done)[0]).toMatchObject({ kind: "add", external: [store], deepLinks: [open] });
  });

  it("inserts the adding after the install when no step adds", () => {
    expect(kinds([text, get, get, text])).toEqual(["text", "install", "add", "text", "text"]);
    expect(guideSteps([get], own, done)[1].step).toBe(own);
  });

  it("adds at the end when there is nothing to install", () => {
    expect(kinds([text])).toEqual(["text", "add", "text"]);
    expect(kinds([])).toEqual(["add", "text"]);
  });

  it("ends with turning the VPN on when the guide stops at the adding", () => {
    const steps = guideSteps([get, add], own, done);
    expect(steps).toHaveLength(3);
    expect(steps[2].step).toBe(done);
  });

  it("installs from the adding step only when no step before it has a store", () => {
    const installs = (steps: ConnectStep[]) => guideSteps(steps, own, done).map((s) => s.installs);
    expect(installs([both, text])).toEqual([true, false]);
    expect(installs([get, both, text])).toEqual([false, false, false]);
  });
});

describe("pickText", () => {
  it("takes the language, then English, then any", () => {
    expect(pickText({ en: "Get", ru: "Скачать" }, "ru")).toBe("Скачать");
    expect(pickText({ en: "Get", de: "Holen" }, "ru")).toBe("Get");
    expect(pickText({ de: "Holen" }, "ru")).toBe("Holen");
  });
});

describe("detectPlatform", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "ios"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8)", "android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", "macos"],
    ["Mozilla/5.0 (X11; Linux x86_64)", "linux"],
    ["Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)", "linux"],
    ["Mozilla/5.0 (Linux; Android 12; BRAVIA 4K UR3)", "androidtv"],
    ["Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0)", null],
    ["Mozilla/5.0 (Web0S; Linux/SmartTV)", null],
    ["curl/8", null],
  ])("%s → %s", (ua, platform) => {
    expect(detectPlatform(ua)).toBe(platform);
  });

  it("tells an iPad, which claims to be a Mac, by its touch points", () => {
    const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
    expect(detectPlatform(ua, 5)).toBe("ios");
    expect(detectPlatform(ua, 0)).toBe("macos");
  });
});
