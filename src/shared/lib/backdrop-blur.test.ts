import { expect, it } from "vitest";

import { hasUnreliableBackdropBlur } from "@shared/lib/backdrop-blur";

const android = (chrome: string) =>
  `Mozilla/5.0 (Linux; Android 12; CET-LX9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 ${chrome} Mobile Safari/537.36`;

it.each([
  ["an old Android WebView", android("Chrome/114.0.5735.196"), true],
  ["the last untrusted version", android("Chrome/119.0.0.0"), true],
  ["the first trusted version", android("Chrome/120.0.0.0"), false],
  ["Firefox on Android", "Mozilla/5.0 (Android 14; Mobile; rv:120.0) Gecko/120.0 Firefox/120.0", false],
  ["an old desktop Chrome", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36", false],
  ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", false],
])("%s", (_name, userAgent, expected) => {
  expect(hasUnreliableBackdropBlur(userAgent)).toBe(expected);
});
