"use client";

import React, { useEffect, useRef } from "react";
import { useTheme } from "@/lib/theme";

interface RibbonSpec {
  color: string;
  alphaDark: number;
  alphaLight: number;
  amplitude: number;
  frequency: number;
  speed: number;
  phase: number;
}

const CLEAN_RIBBONS: RibbonSpec[] = [
  {
    color: "#3578F6",
    alphaDark: 0.65,
    alphaLight: 0.55,
    amplitude: 11,
    frequency: 0.0085,
    speed: 0.014,
    phase: 0,
  },
  {
    color: "#10B981",
    alphaDark: 0.52,
    alphaLight: 0.45,
    amplitude: 8,
    frequency: 0.011,
    speed: 0.011,
    phase: 1.8,
  },
  {
    color: "#8B5CF6",
    alphaDark: 0.48,
    alphaLight: 0.42,
    amplitude: 9,
    frequency: 0.0095,
    speed: 0.016,
    phase: 3.4,
  },
];

export function FinancialCanvasWave({
  className = "h-12 w-full",
}: {
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { theme } = useTheme();
  const isDark = theme === "dark";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let pointerX = 0.5;
    let pointerActive = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      pointerX = (e.clientX - rect.left) / rect.width;
      pointerActive = true;
    };
    const onLeave = () => {
      pointerActive = false;
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);

    let tick = 0;
    let animId = 0;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 400;
      const h = rect.height || 48;
      ctx.clearRect(0, 0, w, h);

      CLEAN_RIBBONS.forEach((wave, idx) => {
        ctx.save();
        ctx.beginPath();
        const midY = h * 0.52;
        for (let x = 0; x <= w; x += 6) {
          const boost = pointerActive
            ? 1 + 0.35 * Math.exp(-Math.pow((x / w - pointerX) * 4.5, 2))
            : 1;
          const y =
            midY +
            Math.sin(x * wave.frequency + tick * wave.speed * 50 + wave.phase) *
              wave.amplitude *
              boost;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = wave.color;
        ctx.globalAlpha = isDark ? wave.alphaDark : wave.alphaLight;
        ctx.lineWidth = idx === 0 ? 2.2 : 1.6;
        ctx.shadowColor = wave.color;
        ctx.shadowBlur = isDark ? 8 : 3;
        ctx.stroke();
        ctx.restore();
      });

      tick += 0.015;
      if (!reducedMotion) {
        animId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [isDark]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
