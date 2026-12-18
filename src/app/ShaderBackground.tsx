import { useEffect, useRef } from "react";

import { useAppearanceQuery } from "@entities/appearance/api";
import { DEFAULT_TIME_SCALE, type ShaderUniforms } from "@app/shaderState";
import { hexToRgbNormalized, rgbToHex } from "@shared/lib/color";
import { resolveShaderStops, type ShaderColors } from "@shared/lib/shaderPalette";
import { setTelegramColor } from "@shared/telegram";

const MIN_FRAME_INTERVAL_MS = 1000 / 30;
const BUFFER_SCALE = 0.5;
// No input for this long and the animation eases to a stop, freeing the GPU
const IDLE_TIMEOUT_MS = 30_000;
const EASE_DURATION_MS = 2_000;
const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
// Safari drops the context on sleep/wake, GPU switches and memory pressure; past this many losses the canvas is hidden for good
const MAX_CONTEXT_LOSSES = 5;
// A GPU that can't keep up shows as rAF falling behind; past this median frame interval the background freezes
const SLOW_FRAME_INTERVAL_MS = 100;
const FRAME_SAMPLE_SIZE = 30;
// shader compile and the first page render stall the opening frames on any GPU
const WARMUP_FRAMES = 10;

// One oversized triangle over the viewport, generated from gl_VertexID; no vertex buffer.
const VERTEX_SHADER = `#version 300 es
out vec2 vUv;

void main() {
  vec2 position = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform float uTime;
uniform float uTimeSin;
uniform float uScrollProgress;
uniform vec3 uStops[4];
uniform float uUvScale;
uniform float uUvDistortionIterations;
uniform float uUvDistortionIntensity;

in vec2 vUv;
out vec4 fragColor;

vec3 mod289(vec3 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 mod289(vec4 x) {
  return x - floor(x * (1.0 / 289.0)) * 289.0;
}

vec4 permute(vec4 x) {
  return mod289(((x * 34.0) + 1.0) * x);
}

vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));

  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  vec2 uv = vUv;
  uv.x += uScrollProgress;
  uv *= uUvScale;
  uv.x /= 1.2;

  for (float i = 0.0; i < uUvDistortionIterations; i++) {
    uv += snoise(vec3(uv - i * 0.2, uTime + i * 32.0)) * uUvDistortionIntensity;
  }

  float colourInput = snoise(vec3(uv, uTimeSin)) * 0.5 + 0.5;
  // the four stops spread evenly over the noise, eased between neighbours
  float s = smoothstep(0.0, 1.0, colourInput) * 3.0;
  vec3 colour = mix(uStops[0], uStops[1], clamp(s, 0.0, 1.0));
  colour = mix(colour, uStops[2], clamp(s - 1.0, 0.0, 1.0));
  colour = mix(colour, uStops[3], clamp(s - 2.0, 0.0, 1.0));
  fragColor = vec4(colour, 1.0);
}
`;

function compileProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader); // only flagged, freed with the program
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  console.error("ShaderBackground: shader link failed", gl.getProgramInfoLog(program));
  gl.deleteProgram(program);
  return null;
}

function applyColors(uniforms: ShaderUniforms, accentColor: string | null, colors: ShaderColors) {
  resolveShaderStops(accentColor, colors).forEach((hex, i) => uniforms.uStops.value.set(hexToRgbNormalized(hex), i * 3));
}

// a stored appearance from before shader colors existed has none
const FOLLOW_ACCENT: ShaderColors = { base: null, tones: null };

/** App-wide background, mounted once at the app root: the noise-gradient canvas, or the base color alone. */
export function ShaderBackground() {
  const { data: appearance } = useAppearanceQuery();
  if (appearance?.backgroundMode === "SOLID") return <SolidBackground />;
  return <ShaderCanvas />;
}

function SolidBackground() {
  const { data: appearance } = useAppearanceQuery();
  const accentColor = appearance?.primaryColor ?? null;
  const shaderColors = appearance?.shaderColors ?? FOLLOW_ACCENT;

  // no canvas, so no WebGL context at all
  useEffect(() => {
    const color = resolveShaderStops(accentColor, shaderColors)[0];
    document.documentElement.style.backgroundColor = color;
    setTelegramColor(color);
  }, [accentColor, shaderColors]);

  return null;
}

function ShaderCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uniformsRef = useRef<ShaderUniforms | null>(null);
  const loopRef = useRef<{ redraw: () => void; resume: () => void; stop: () => void } | null>(null);
  const { data: appearance } = useAppearanceQuery();
  const accentColor = appearance?.primaryColor ?? null;
  const shaderColors = appearance?.shaderColors ?? FOLLOW_ACCENT;
  // hidden until the shop's colors are known (stored from the last visit or fetched): no flash of the default ones
  const loaded = appearance !== undefined;
  // off keeps the last frame on screen: the brand gradient stays, the GPU rests
  const shaderEnabled = appearance?.backgroundMode === "ANIMATED";
  const enabledRef = useRef(shaderEnabled);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let gl: WebGL2RenderingContext | null;
    try {
      // null on software rendering (SwiftShader, llvmpipe, blocklisted driver): the noise would crawl on the CPU
      gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    } catch {
      gl = null;
    }
    // Safari hands out an already-lost context once it has blocked WebGL for the site
    if (!gl || gl.isContextLost()) return;
    // `gl` narrowing doesn't survive into the closures below
    const context = gl;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Half a CSS pixel per buffer pixel, upscaled by the browser: every fragment
    // costs 4 snoise() calls (~400 ALU ops), and a low-frequency gradient that
    // sits under a backdrop-blur has no detail to lose at quarter density.
    const resize = () => {
      canvas.width = Math.ceil(window.innerWidth * BUFFER_SCALE);
      canvas.height = Math.ceil(window.innerHeight * BUFFER_SCALE);
      context.viewport(0, 0, canvas.width, canvas.height);
    };

    const uniforms: ShaderUniforms = {
      uTime: { value: 0 },
      uTimeSin: { value: 0 },
      uScrollProgress: { value: 0 },
      uStops: { value: new Float32Array(12) },
      uUvScale: { value: 1 },
      uUvDistortionIterations: { value: 3 },
      uUvDistortionIntensity: { value: 0.15 },
    };
    // the first frame already in the shop's colors; the effects below follow later changes
    applyColors(uniforms, accentColor, shaderColors);

    let program: WebGLProgram | null = null;
    let locations = {} as Record<keyof ShaderUniforms, WebGLUniformLocation | null>;
    // Every GL object dies with the context, so a restored one needs all of this again.
    function setup(): boolean {
      program = compileProgram(context);
      if (!program) return false;
      for (const name of Object.keys(uniforms) as (keyof ShaderUniforms)[]) {
        locations[name] = context.getUniformLocation(program, name);
      }
      context.useProgram(program);
      resize();
      return true;
    }
    if (!setup()) return;

    uniformsRef.current = uniforms;

    // Re-uploaded every frame so outside writes to `uniforms` (the effects below) apply on the next draw.
    function renderFrame() {
      context.uniform1f(locations.uTime, uniforms.uTime.value);
      context.uniform1f(locations.uTimeSin, uniforms.uTimeSin.value);
      context.uniform1f(locations.uScrollProgress, uniforms.uScrollProgress.value);
      context.uniform3fv(locations.uStops, uniforms.uStops.value);
      context.uniform1f(locations.uUvScale, uniforms.uUvScale.value);
      context.uniform1f(locations.uUvDistortionIterations, uniforms.uUvDistortionIterations.value);
      context.uniform1f(locations.uUvDistortionIntensity, uniforms.uUvDistortionIntensity.value);
      context.drawArrays(context.TRIANGLES, 0, 3);
    }
    renderFrame();

    function onResize() {
      resize();
      renderFrame();
    }
    window.addEventListener("resize", onResize);

    function onScroll() {
      uniforms.uScrollProgress.value = window.scrollY * 0.0005;
    }
    window.addEventListener("scroll", onScroll, { passive: true });

    let frame = 0;

    let contextLosses = 0;

    function hideForGood() {
      stop();
      canvas!.style.display = "none";
    }

    function onContextLost(event: Event) {
      stop();
      // preventDefault() is what asks the browser for a webglcontextrestored
      if (++contextLosses > MAX_CONTEXT_LOSSES) return hideForGood();
      event.preventDefault();
    }

    function onContextRestored() {
      if (!setup()) return hideForGood();
      renderFrame();
      if (!reduceMotion && document.hasFocus()) start();
    }
    canvas.addEventListener("webglcontextlost", onContextLost, false);
    canvas.addEventListener("webglcontextrestored", onContextRestored, false);

    // Time is accumulated per frame rather than derived from a start timestamp,
    // so pauses (blur, idle) and the idle ease both keep uTime continuous.
    let elapsed = 0;
    let lastTick = performance.now();
    let lastDraw = 0;
    let lastActivity = lastTick;
    // 0..1 multiplier on animation speed, eased toward 0 while idle
    let motion = 1;
    let running = false;
    // set once the GPU proves too slow: the last frame stays, only resize and color changes redraw it
    let frozen = false;
    let warmup = WARMUP_FRAMES;
    const intervals: number[] = [];

    function checkFrameRate(interval: number) {
      if (warmup > 0) {
        warmup--;
        return;
      }
      intervals.push(interval);
      if (intervals.length < FRAME_SAMPLE_SIZE) return;
      // median: a single hitch (hidden tab, heavy React render) doesn't count
      const median = intervals.sort((a, b) => a - b)[FRAME_SAMPLE_SIZE >> 1];
      intervals.length = 0;
      if (median > SLOW_FRAME_INTERVAL_MS) {
        frozen = true;
        stop();
      }
    }

    // rafTime is set only on frames from the loop, not on the direct call from start()
    function render(rafTime?: number) {
      const now = performance.now();
      if (running) {
        frame = requestAnimationFrame(render);
      }
      // rAF runs at display refresh (120Hz on ProMotion), but the motion is
      // slow enough that 30fps looks the same
      if (now - lastDraw < MIN_FRAME_INTERVAL_MS) return;
      lastDraw = now;
      const dt = now - lastTick;
      lastTick = now;

      const idle = now - lastActivity > IDLE_TIMEOUT_MS;
      motion = Math.min(1, Math.max(0, motion + (idle ? -dt : dt) / EASE_DURATION_MS));
      const eased = motion * motion * (3 - 2 * motion);
      elapsed += (dt / 1000) * DEFAULT_TIME_SCALE * eased;

      uniforms.uTime.value = elapsed;
      // one value per frame, not per fragment
      uniforms.uTimeSin.value = Math.sin(uniforms.uTime.value);
      renderFrame();
      if (idle && motion === 0) stop();
      else if (rafTime !== undefined) checkFrameRate(dt);
    }

    function start() {
      if (running || frozen || !enabledRef.current || context.isContextLost()) return;
      running = true;
      lastTick = performance.now();
      render();
    }

    function stop() {
      running = false;
      cancelAnimationFrame(frame);
    }

    function onActivity() {
      lastActivity = performance.now();
      start();
    }

    if (reduceMotion) {
      render();
    } else {
      start();
      // rAF stops only when the tab is hidden, not on blur, so a dashboard on
      // a second monitor would keep the GPU busy
      window.addEventListener("blur", stop);
      window.addEventListener("focus", onActivity);
      for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onActivity, { passive: true });
    }

    loopRef.current = {
      redraw: renderFrame,
      resume() {
        renderFrame();
        if (!reduceMotion) onActivity();
      },
      stop,
    };

    return () => {
      uniformsRef.current = null;
      loopRef.current = null;
      stop();
      window.removeEventListener("blur", stop);
      window.removeEventListener("focus", onActivity);
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onActivity);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      context.deleteProgram(program);
      // No WEBGL_lose_context here: the canvas is reused across StrictMode/HMR
      // remounts, and a force-lost context breaks the next getContext() in Safari.
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one context per mount; colors only seed the first frame
  }, []);

  // iOS Safari paints its bars with the page background, never the canvas: the stops' average blends in best
  useEffect(() => {
    if (!loaded) return;
    const rgb = resolveShaderStops(accentColor, shaderColors).map(hexToRgbNormalized);
    const average = (channel: number) => (rgb.reduce((sum, color) => sum + color[channel], 0) / rgb.length) * 255;
    const color = rgbToHex(average(0), average(1), average(2));
    document.documentElement.style.backgroundColor = color;
    setTelegramColor(color);
  }, [loaded, accentColor, shaderColors]);

  // a refetched appearance; updates the running shader's uniforms in place
  useEffect(() => {
    if (!uniformsRef.current) return;
    applyColors(uniformsRef.current, accentColor, shaderColors);
    loopRef.current?.redraw();
  }, [accentColor, shaderColors]);

  useEffect(() => {
    enabledRef.current = shaderEnabled;
    if (shaderEnabled) loopRef.current?.resume();
    else loopRef.current?.stop();
  }, [shaderEnabled]);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none fixed inset-0 -z-20 h-full w-full ${loaded ? "" : "hidden"}`}
    />
  );
}
