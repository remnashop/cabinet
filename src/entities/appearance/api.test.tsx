import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAppearanceQuery, toAppearance, type Appearance } from "@entities/appearance/api";
import { BrandMark } from "@entities/appearance/BrandMark";
import { until } from "@shared/testing/until";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EMPTY = {
  brand_name: null,
  primary_color: null,
  shader_base: null,
  shader_tones: null,
  shader_enabled: true,
  has_logo: false,
  has_favicon: false,
};

describe("toAppearance", () => {
  it("leaves unset values empty for the defaults", () => {
    const result = toAppearance(EMPTY, 1);

    expect(result.brandName).toBeNull();
    expect(result.primaryColor).toBeNull();
    expect(result.logoUrl).toBeNull();
    expect(result.faviconUrl).toBeNull();
  });

  it("takes the cabinet's own values", () => {
    const settings = { ...EMPTY, brand_name: "Acme", has_logo: true, has_favicon: true, shader_enabled: false };
    const result = toAppearance(settings, 1);

    expect(result.brandName).toBe("Acme");
    expect(result.logoUrl).toBe("/api/appearance/cabinet/logo?v=1");
    expect(result.faviconUrl).toBe("/api/appearance/cabinet/favicon?v=1");
    expect(result.backgroundMode).toBe("STATIC");
  });

  it("takes the background mode over the older shader switch", () => {
    expect(toAppearance({ ...EMPTY, background_mode: "SOLID" }, 1).backgroundMode).toBe("SOLID");
    expect(toAppearance(EMPTY, 1).backgroundMode).toBe("ANIMATED");
  });

  it("takes the theme, empty when the server doesn't send it", () => {
    const result = toAppearance({ ...EMPTY, theme_colors: { foreground: "#000000" }, custom_css: "a{}" }, 1);

    expect(result.themeColors).toEqual({ foreground: "#000000" });
    expect(result.customCss).toBe("a{}");
    expect(toAppearance(EMPTY, 1).themeColors).toEqual({});
    expect(toAppearance(EMPTY, 1).customCss).toBe("");
  });

  it("takes the snowfall switch", () => {
    expect(toAppearance({ ...EMPTY, snow_enabled: true }, 1).snowEnabled).toBe(true);
  });

  it("keeps the snowfall off when the server doesn't send it", () => {
    expect(toAppearance(EMPTY, 1).snowEnabled).toBe(false);
  });

  it("takes the snowdrifts switch", () => {
    expect(toAppearance({ ...EMPTY, snow_drifts_enabled: true }, 1).snowDriftsEnabled).toBe(true);
  });

  it("keeps the snowdrifts off when the server doesn't send them", () => {
    expect(toAppearance(EMPTY, 1).snowDriftsEnabled).toBe(false);
  });
});

it("falls back to the built-in mark on an image error and tries a new logo URL", async () => {
  const client = new QueryClient();
  const container = document.createElement("div");
  const root = createRoot(container);
  const logo = (version: number) => toAppearance({ ...EMPTY, has_logo: true }, version);
  client.setQueryData(["appearance"], logo(1));
  await act(async () =>
    root.render(<QueryClientProvider client={client}><BrandMark className="size-8" /></QueryClientProvider>),
  );
  const image = container.querySelector("img")!;
  expect(image.getAttribute("src")).toBe(logo(1).logoUrl);
  act(() => { image.dispatchEvent(new Event("error")); });
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg.size-8")).not.toBeNull();

  act(() => { client.setQueryData(["appearance"], logo(2)); });
  await until(() => expect(container.querySelector("img")?.getAttribute("src")).toBe(logo(2).logoUrl));
  act(() => root.unmount());
});

describe("useAppearanceQuery", () => {
  let root: ReturnType<typeof createRoot> | undefined;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = undefined;
    vi.unstubAllGlobals();
    localStorage.removeItem("cabinet_appearance");
  });

  it("keeps the last visit's appearance when the request fails", async () => {
    localStorage.setItem("cabinet_appearance", JSON.stringify(toAppearance({ ...EMPTY, brand_name: "Acme" }, 1)));
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const seen: { data?: Appearance; isError: boolean } = { isError: false };
    function Probe() {
      const { data, isError } = useAppearanceQuery();
      useEffect(() => void Object.assign(seen, { data, isError }));
      return null;
    }
    root = createRoot(document.createElement("div"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root?.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
    await until(() => expect(seen.isError).toBe(true));

    expect(fetchMock).toHaveBeenCalled();
    expect(seen.data?.brandName).toBe("Acme");
  });

  it("reads the background mode of an appearance stored before the modes", async () => {
    const { backgroundMode: _, ...older } = toAppearance(EMPTY, 1);
    localStorage.setItem("cabinet_appearance", JSON.stringify({ ...older, shaderEnabled: false }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const seen: { data?: Appearance; isError: boolean } = { isError: false };
    function Probe() {
      const { data, isError } = useAppearanceQuery();
      useEffect(() => void Object.assign(seen, { data, isError }));
      return null;
    }
    root = createRoot(document.createElement("div"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root?.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
    await until(() => expect(seen.isError).toBe(true));

    expect(seen.data?.backgroundMode).toBe("STATIC");
  });
});
