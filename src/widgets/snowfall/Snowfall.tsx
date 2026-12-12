import { useEffect, useRef, useSyncExternalStore } from "react";

import { useAppearanceQuery } from "@entities/appearance/api";

const FLAKE_COUNT = 80;
const OPACITY_LEVELS = [0.45, 0.65, 0.85] as const;
const MIN_FRAME_INTERVAL_MS = 1000 / 30;
// a long hidden tab must not teleport every flake on return
const MAX_FRAME_SECONDS = 0.05;
// no input for this long and the snow stops falling: no new flakes, the loop ends once the last one is gone
const IDLE_TIMEOUT_MS = 30_000;
const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
// full frame rate this long after a scroll, so caps stay glued to their cards
const SCROLL_SMOOTH_MS = 400;

const DRIFT_CELL = 4;
const CAP_HEIGHT = 9;
const CAP_SELECTOR = ".glass-panel";
// the header capsule is glass only on desktop
const DESKTOP_CAP_SELECTOR = ".glass-panel, .lg\\:glass-panel";
const DESKTOP_QUERY = "(min-width: 64rem)";
// a drift canvas stays under iOS's canvas area limit (16.7M pixels)
const MAX_DRIFT_PIXELS = 12_000_000;
const DRIFT_FILL = "rgba(240, 245, 255, 0.92)";
// drifts settle in over this instead of popping up
const APPEAR_SECONDS = 2;

interface Flake {
  x: number;
  y: number;
  radius: number;
  speed: number;
  level: number;
  phase: number;
  falling: boolean;
}

// above the screen, up to a screen high, so flakes trickle in instead of already being there
function spawnFlake(width: number, height: number): Flake {
  return {
    x: Math.random() * width,
    y: -Math.random() * height,
    radius: 1 + Math.random() * 2,
    speed: 20 + Math.random() * 40,
    level: Math.floor(Math.random() * OPACITY_LEVELS.length),
    phase: Math.random() * Math.PI * 2,
    falling: true,
  };
}

interface Cap {
  left: number;
  top: number;
  width: number;
  heights: Float32Array;
  corners: Corners;
  alpha: number;
}

interface Batch {
  context: CanvasRenderingContext2D;
  box: DOMRect;
  ratio: number;
  caps: Cap[];
}

interface Layer {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  // the scroller's inline position before the layer made it a containing block
  position: string;
}

interface Fade {
  masked: boolean;
  start: number;
  size: number;
  bottomSize: number;
}

function scrollerOf(element: Element): Element | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
  }
  return null;
}

// the scroller's own mask, so a cap fades and clips exactly like the card under it
function measureFade(scroller: Element): Fade {
  const style = getComputedStyle(scroller);
  const masked = (style.maskImage || style.getPropertyValue("-webkit-mask-image")) !== "none";
  if (!masked) return { masked, start: 0, size: 0, bottomSize: 0 };
  // the variable is inherited by scrollers inside, so the class decides
  if (scroller.classList.contains("scroll-fade-top")) {
    return { masked, start: 0, size: parseFloat(style.getPropertyValue("--page-fade-size")), bottomSize: 0 };
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;height:var(--fade-top-start,0px);width:var(--fade-top-size,12px);min-height:0";
  const bottomProbe = document.createElement("div");
  bottomProbe.style.cssText = "position:absolute;visibility:hidden;height:var(--fade-bottom-size,16px)";
  scroller.append(probe, bottomProbe);
  const fade = { masked, start: probe.offsetHeight, size: probe.offsetWidth, bottomSize: bottomProbe.offsetHeight };
  probe.remove();
  bottomProbe.remove();
  return fade;
}

// cards fade in and out on page changes while already in place: the cap follows their opacity
function opacityOf(element: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
    opacity *= parseFloat(getComputedStyle(node).opacity);
    if (opacity < 0.01) return 0;
  }
  return opacity;
}

function ramp(value: number, size: number): number {
  return size > 0 ? Math.max(0, Math.min(1, value / size)) : value >= 0 ? 1 : 0;
}

// smooth bumps in [0, 1], tapered to 0 at both ends
function driftProfile(cols: number, seed: number): Float32Array {
  const heights = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    const x = i * DRIFT_CELL;
    const wave = Math.sin(x * 0.02 + seed) * 0.5 + Math.sin(x * 0.055 + seed * 2) * 0.3 + Math.sin(x * 0.13 + seed * 3) * 0.2;
    // the last sin(π) rounds to a tiny negative, and sqrt of it is NaN
    const taper = Math.sqrt(Math.max(0, Math.sin((Math.PI * i) / Math.max(cols - 1, 1))));
    heights[i] = (0.55 + 0.45 * wave) * taper;
  }
  return heights;
}

interface Corners {
  left: number;
  right: number;
}

const SQUARE: Corners = { left: 0, right: 0 };
const STEEPEST_COS = Math.cos((50 * Math.PI) / 180);

// the base follows a rounded top edge and the snow thins out into each corner; corners are
// traced pixel by pixel, the straight part cell by cell
function fillDrift(
  context: CanvasRenderingContext2D,
  left: number,
  width: number,
  baseY: number,
  heights: Float32Array,
  scale: number,
  corners: Corners = SQUARE,
) {
  const right = left + width;
  const cell = width / Math.max(heights.length - 1, 1);
  const base = (x: number) => {
    const fromLeft = x - left;
    const fromRight = right - x;
    let r = 0;
    let edge = Infinity;
    if (fromLeft < corners.left) [r, edge] = [corners.left, fromLeft];
    else if (fromRight < corners.right) [r, edge] = [corners.right, fromRight];
    if (edge === Infinity) return { y: baseY, fade: 1 };
    const dx = r - Math.max(edge, 0);
    const rise = Math.sqrt(Math.max(r * r - dx * dx, 0));
    // cos of the slope: snow holds on the flat of the corner and is gone past ~50°
    const fade = Math.max(0, (rise / r - STEEPEST_COS) / (1 - STEEPEST_COS));
    return { y: baseY + r - rise, fade };
  };
  const heightAt = (x: number) => {
    const at = Math.min(Math.max((x - left) / cell, 0), heights.length - 1);
    const i = Math.floor(at);
    const next = heights[Math.min(i + 1, heights.length - 1)];
    return heights[i] + (next - heights[i]) * (at - i);
  };
  const xs: number[] = [];
  for (let x = left; x < right; ) {
    xs.push(x);
    const inCorner = x - left < corners.left || right - x <= corners.right + DRIFT_CELL;
    x += inCorner ? 1 : DRIFT_CELL;
  }
  xs.push(right);

  context.beginPath();
  for (const x of xs) {
    const { y, fade } = base(x);
    context.lineTo(x, y - heightAt(x) * scale * fade);
  }
  for (let i = xs.length - 1; i >= 0; i--) context.lineTo(xs[i], base(xs[i]).y);
  context.closePath();
  context.fill();
}

function capCols(rect: DOMRect): number {
  return Math.max(2, Math.floor(rect.width / DRIFT_CELL) + 1);
}

// The app frame holds the drifts' canvas under its dialogs, so a dialog and its backdrop
// cover the drifts like the rest of the page; elsewhere drifts share the flakes' canvas.
let driftSlot: HTMLCanvasElement | null = null;
const slotListeners = new Set<() => void>();

function setDriftSlot(canvas: HTMLCanvasElement | null) {
  driftSlot = canvas;
  slotListeners.forEach((listener) => listener());
}

function useDriftSlot(): HTMLCanvasElement | null {
  return useSyncExternalStore(
    (listener) => {
      slotListeners.add(listener);
      return () => slotListeners.delete(listener);
    },
    () => driftSlot,
  );
}

/** Goes right before the frame's dialog root. Desktop: fixed over the frame, its containing block. A phone, where
 *  the page itself scrolls: a two-screen window of the frame around the visible part, scrolling with it. */
// under the dialogs (z-40) and, on a phone, the bottom nav (z-10): the frame is no stacking context there
export function SnowDriftLayer() {
  return (
    <canvas
      ref={setDriftSlot}
      className="pointer-events-none absolute inset-x-0 top-0 z-[5] w-full lg:fixed lg:inset-0 lg:h-full"
    />
  );
}

export function Snowfall() {
  // a stored appearance from before the switches has neither
  const appearance = useAppearanceQuery().data;
  const enabled = appearance?.snowEnabled ?? false;
  const drifts = appearance?.snowDriftsEnabled ?? false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const slot = useDriftSlot();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const driftContext = slot?.getContext("2d") ?? context;

    let width = 0;
    let height = 0;
    const caps = new WeakMap<Element, Float32Array>();
    // media queries change corners and which box scrolls: a resize drops all three
    let radii = new WeakMap<Element, Corners>();
    let scrollers = new WeakMap<Element, Element | null>();
    let fades = new Map<Element, Fade>();

    const scrollerFor = (element: Element): Element | null => {
      let scroller = scrollers.get(element);
      if (scroller === undefined) {
        scroller = scrollerOf(element);
        scrollers.set(element, scroller);
      }
      return scroller;
    };
    const boxOf = (element: Element, frameRects: Map<Element, DOMRect>): DOMRect => {
      let box = frameRects.get(element);
      if (!box) {
        box = element.getBoundingClientRect();
        frameRects.set(element, box);
      }
      return box;
    };
    const visibility = (element: Element, y: number, frameRects: Map<Element, DOMRect>): number => {
      const scroller = scrollerFor(element);
      if (!scroller) return 1;
      let fade = fades.get(scroller);
      if (!fade) {
        fade = measureFade(scroller);
        fades.set(scroller, fade);
      }
      const box = boxOf(scroller, frameRects);
      return Math.min(ramp(y - box.top - fade.start, fade.size), ramp(box.bottom - y, fade.bottomSize));
    };
    const cornersOf = (element: Element, rect: DOMRect): Corners => {
      let own = radii.get(element);
      if (!own) {
        const style = getComputedStyle(element);
        own = { left: parseFloat(style.borderTopLeftRadius) || 0, right: parseFloat(style.borderTopRightRadius) || 0 };
        radii.set(element, own);
      }
      // CSS clamps a pill's 9999px radius to half its size
      const limit = Math.min(rect.width / 2, rect.height / 2);
      return { left: Math.min(own.left, limit), right: Math.min(own.right, limit) };
    };
    const capFor = (element: Element, rect: DOMRect, index: number): Float32Array => {
      const cols = capCols(rect);
      let heights = caps.get(element);
      if (heights?.length !== cols) {
        heights = driftProfile(cols, index + 1);
        caps.set(element, heights);
      }
      return heights;
    };

    // a frame's caps per canvas: the canvas is repainted only when they differ from the last painted ones
    const batches = new Map<HTMLCanvasElement, Batch>();
    const painted = new WeakMap<HTMLCanvasElement, string>();
    const fitCanvas = (target: HTMLCanvasElement, targetContext: CanvasRenderingContext2D): Batch => {
      const box = target.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_DRIFT_PIXELS / Math.max(1, box.width * box.height)));
      const w = Math.round(box.width * ratio);
      const h = Math.round(box.height * ratio);
      // resizing wipes the canvas
      if (target.width !== w || target.height !== h) {
        target.width = w;
        target.height = h;
        painted.delete(target);
      }
      const batch = { context: targetContext, box, ratio, caps: [] };
      batches.set(target, batch);
      return batch;
    };
    // a window around the visible part, kept inside the content: a content-tall canvas hits the pixel cap
    // on long pages and goes coarse, and its own height would keep the content from ever shrinking
    // moved in quarter-screen steps, so a scroll repaints it a few times a screen, not every frame
    const placeWindow = (target: HTMLCanvasElement, scrolled: number, viewHeight: number, contentHeight: number) => {
      const windowHeight = Math.min(contentHeight, viewHeight * 2);
      const step = Math.max(1, Math.round(viewHeight / 4));
      const snapped = Math.floor((scrolled - viewHeight / 2) / step) * step;
      const windowTop = Math.round(Math.min(Math.max(0, snapped), contentHeight - windowHeight));
      if (target.style.top !== `${windowTop}px`) target.style.top = `${windowTop}px`;
      if (target.style.height !== `${windowHeight}px`) target.style.height = `${windowHeight}px`;
    };
    const fitDrifts = (): Batch => {
      if (!slot) {
        const shared = { context, box: new DOMRect(), ratio: 1, caps: [] };
        batches.set(canvas, shared);
        return shared;
      }
      // a phone scrolls the page: the canvas sits in the frame and scrolls with it, so caps never trail the cards
      if (getComputedStyle(slot).position === "absolute") {
        const frame = slot.parentElement?.getBoundingClientRect();
        if (frame) placeWindow(slot, -frame.top, height, Math.ceil(frame.height));
      } else if (slot.style.height) {
        slot.style.top = "";
        slot.style.height = "";
      }
      return fitCanvas(slot, driftContext);
    };
    const layers = new Map<HTMLElement, Layer>();
    const fitLayer = (scroller: HTMLElement, layer: Layer) => {
      const top = scroller.getBoundingClientRect().top - scroller.scrollTop;
      let bottom = top + scroller.clientHeight;
      for (const child of scroller.children) {
        if (child !== layer.canvas) bottom = Math.max(bottom, child.getBoundingClientRect().bottom);
      }
      placeWindow(layer.canvas, scroller.scrollTop, scroller.clientHeight, Math.ceil(bottom - top));
      return fitCanvas(layer.canvas, layer.context);
    };
    // pages outside the frame (sign-in) scroll the document itself: their caps ride a window of it
    let pageLayer: Omit<Layer, "position"> | null = null;
    const fitPage = (layer: Omit<Layer, "position">) => {
      let bottom = height;
      for (const child of document.body.children) {
        if (child !== layer.canvas) bottom = Math.max(bottom, child.getBoundingClientRect().bottom + window.scrollY);
      }
      placeWindow(layer.canvas, window.scrollY, height, Math.ceil(bottom));
      return fitCanvas(layer.canvas, layer.context);
    };
    const pageLayerOf = () => {
      if (pageLayer) return pageLayer;
      const pageCanvas = document.createElement("canvas");
      const pageContext = pageCanvas.getContext("2d");
      if (!pageContext) return null;
      // where the flakes' canvas drew them before: over the page
      pageCanvas.style.cssText = "position:absolute;top:0;left:0;width:100%;pointer-events:none;z-index:50";
      document.body.append(pageCanvas);
      pageLayer = { canvas: pageCanvas, context: pageContext };
      fitPage(pageLayer);
      return pageLayer;
    };
    const layerOf = (scroller: HTMLElement): Layer | null => {
      const existing = layers.get(scroller);
      if (existing) return existing;
      const layerCanvas = document.createElement("canvas");
      const layerContext = layerCanvas.getContext("2d");
      if (!layerContext) return null;
      // last, above the cards; under the page's own z-indexed bars and popovers
      layerCanvas.style.cssText = "position:absolute;top:0;left:0;width:100%;pointer-events:none;z-index:5";
      const layer = { canvas: layerCanvas, context: layerContext, position: scroller.style.position };
      if (getComputedStyle(scroller).position === "static") scroller.style.position = "relative";
      scroller.append(layerCanvas);
      layers.set(scroller, layer);
      fitLayer(scroller, layer);
      return layer;
    };
    const dropLayer = (scroller: HTMLElement, layer: Layer) => {
      layer.canvas.remove();
      scroller.style.position = layer.position;
      layers.delete(scroller);
    };
    const resize = () => {
      // flakes are soft dots: device pixels would only quadruple the repaint; caps drawn here as a fallback keep them
      const ratio = slot || !drifts ? 1 : window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      fades = new Map();
      radii = new WeakMap();
      scrollers = new WeakMap();
    };
    resize();
    const flakes = Array.from({ length: FLAKE_COUNT }, () => spawnFlake(width, height));

    let frame = 0;
    let running = false;
    let last = 0;
    let lastDraw = 0;
    let lastActivity = performance.now();
    let smoothUntil = 0;
    let appear = 0;

    const paint = (target: HTMLCanvasElement, batch: Batch) => {
      const { context: targetContext, box, ratio, caps: targetCaps } = batch;
      // the flakes' canvas, already cleared this frame, carries the caps where no frame holds them
      if (target !== canvas) {
        const signature = targetCaps
          .map((cap) => [cap.left - box.left, cap.top - box.top, cap.width, cap.alpha * 1000].map(Math.round).join(","))
          .join(";");
        if (painted.get(target) === signature) return;
        painted.set(target, signature);
        targetContext.setTransform(1, 0, 0, 1, 0, 0);
        targetContext.clearRect(0, 0, target.width, target.height);
        targetContext.setTransform(ratio, 0, 0, ratio, -box.left * ratio, -box.top * ratio);
      }
      targetContext.fillStyle = DRIFT_FILL;
      for (const cap of targetCaps) {
        targetContext.globalAlpha = cap.alpha;
        fillDrift(targetContext, cap.left, cap.width, cap.top, cap.heights, CAP_HEIGHT, cap.corners);
      }
      targetContext.globalAlpha = 1;
    };

    // drifts toggled restarts this effect, whose cleanup clears the slot: off means nothing to redraw
    const drawCaps = () => {
      if (!drifts) return;
      batches.clear();
      const frameBatch = fitDrifts();
      // a scroller gone with its page takes its layer along
      for (const [scroller, layer] of layers) {
        if (scroller.isConnected) fitLayer(scroller, layer);
        else dropLayer(scroller, layer);
      }
      if (pageLayer) fitPage(pageLayer);
      const frameRects = new Map<Element, DOMRect>();
      document.querySelectorAll(window.matchMedia(DESKTOP_QUERY).matches ? DESKTOP_CAP_SELECTOR : CAP_SELECTOR).forEach((element, index) => {
        const rect = element.getBoundingClientRect();
        if (rect.width < 48) return;
        const add = (batch: Batch | undefined, alpha: number) => {
          if (!batch || alpha <= 0) return;
          batch.caps.push({ left: rect.left, top: rect.top, width: rect.width, heights: capFor(element, rect, index), corners: cornersOf(element, rect), alpha: alpha * appear });
        };
        // only what lands on a window of the page or of a scroller: anything else would repaint it for nothing
        const onWindow = (batch: Batch) => rect.bottom >= batch.box.top && rect.top - CAP_HEIGHT <= batch.box.bottom;
        // a scroller carries its cards' caps; one poking out over the scroller's top edge would be clipped there,
        // so it stays on the frame's canvas with the header's
        const scroller = scrollerFor(element);
        if (!slot && !scroller) {
          if (rect.bottom < -height || rect.top > height * 2) return;
          const layer = pageLayerOf();
          const batch = layer ? batches.get(layer.canvas) : undefined;
          if (batch && onWindow(batch)) add(batch, opacityOf(element));
          return;
        }
        if (slot && scroller instanceof HTMLElement && rect.top - CAP_HEIGHT >= boxOf(scroller, frameRects).top) {
          const box = boxOf(scroller, frameRects);
          if (rect.bottom < box.top - height || rect.top > box.bottom + height) return;
          const layer = layerOf(scroller);
          const batch = layer ? batches.get(layer.canvas) : undefined;
          if (batch && onWindow(batch)) add(batch, opacityOf(element));
          return;
        }
        // the phone's page window reaches past the screen
        if (slot ? !onWindow(frameBatch) : rect.bottom < 0 || rect.top > height) return;
        // judged at the element's own top edge: a bar flush with its scroller's top keeps its cap
        add(frameBatch, visibility(element, rect.top + 0.5, frameRects) * opacityOf(element));
      });
      batches.forEach((batch, target) => paint(target, batch));
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now >= smoothUntil && now - lastDraw < MIN_FRAME_INTERVAL_MS) return;
      lastDraw = now;
      const dt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
      last = now;
      appear = Math.min(1, appear + dt / APPEAR_SECONDS);
      const idle = now - lastActivity > IDLE_TIMEOUT_MS;

      context.clearRect(0, 0, width, height);
      const paths = OPACITY_LEVELS.map(() => new Path2D());
      let falling = 0;
      for (const flake of flakes) {
        if (!flake.falling) continue;
        flake.y += flake.speed * dt;
        flake.phase += dt;
        if (flake.y - flake.radius > height) {
          if (idle) {
            flake.falling = false;
            continue;
          }
          Object.assign(flake, spawnFlake(width, height), { y: -flake.radius });
        }
        falling++;
        const x = flake.x + Math.sin(flake.phase) * 10;
        const path = paths[flake.level];
        path.moveTo(x + flake.radius, flake.y);
        path.arc(x, flake.y, flake.radius, 0, Math.PI * 2);
      }
      context.fillStyle = "#fff";
      paths.forEach((path, level) => {
        context.globalAlpha = OPACITY_LEVELS[level];
        context.fill(path);
      });
      context.globalAlpha = 1;
      drawCaps();

      // the last flake is gone: nothing moves until the next input
      if (idle && falling === 0 && appear === 1) stop();
    };

    const start = () => {
      if (running || document.hidden) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(frame);
    };
    const onActivity = () => {
      lastActivity = performance.now();
      for (const flake of flakes) if (!flake.falling) Object.assign(flake, spawnFlake(width, height));
      start();
    };
    const onScroll = () => {
      smoothUntil = performance.now() + SCROLL_SMOOTH_MS;
      onActivity();
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onResize = () => {
      resize();
      onActivity();
    };

    start();
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, onActivity, { passive: true, capture: true }));
    return () => {
      stop();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("scroll", onScroll, { capture: true });
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, onActivity, { capture: true }));
      for (const [scroller, layer] of layers) dropLayer(scroller, layer);
      pageLayer?.canvas.remove();
      if (slot) {
        driftContext.setTransform(1, 0, 0, 1, 0, 0);
        driftContext.clearRect(0, 0, slot.width, slot.height);
        slot.style.top = "";
        slot.style.height = "";
      }
    };
  }, [enabled, reducedMotion, drifts, slot]);

  if (!enabled || reducedMotion) return null;
  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-50 h-full w-full" />;
}
