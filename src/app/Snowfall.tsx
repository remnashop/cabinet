import { useEffect, useRef } from "react";

import { useAppearanceQuery } from "@entities/appearance/api";

const FLAKE_COUNT = 80;
// a long hidden tab must not teleport every flake on return
const MAX_FRAME_SECONDS = 0.05;

interface Flake {
  x: number;
  y: number;
  radius: number;
  speed: number;
  opacity: number;
  phase: number;
}

function spawnFlake(width: number, height: number): Flake {
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    radius: 1 + Math.random() * 2,
    speed: 20 + Math.random() * 40,
    opacity: 0.4 + Math.random() * 0.5,
    phase: Math.random() * Math.PI * 2,
  };
}

export function Snowfall() {
  // a stored appearance from before the switch has no snowEnabled
  const enabled = useAppearanceQuery().data?.snowEnabled ?? false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let width = 0;
    let height = 0;
    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const flakes = Array.from({ length: FLAKE_COUNT }, () => spawnFlake(width, height));

    let frame = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
      last = now;
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#fff";
      for (const flake of flakes) {
        flake.y += flake.speed * dt;
        flake.phase += dt;
        if (flake.y - flake.radius > height) {
          Object.assign(flake, spawnFlake(width, height), { y: -flake.radius });
        }
        context.globalAlpha = flake.opacity;
        context.beginPath();
        context.arc(flake.x + Math.sin(flake.phase) * 10, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, reducedMotion]);

  if (!enabled || reducedMotion) return null;
  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-50 h-full w-full" />;
}
