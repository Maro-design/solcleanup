"use client";

/**
 * Spinning 3D globe (cobe, WebGL) with one glowing marker per city that
 * visited. Drag to turn it. Respects reduced motion (no auto-spin) and the
 * site's light/dark theme.
 */
import createGlobe from "cobe";
import { useEffect, useRef } from "react";

export interface GlobePoint {
  lat: number;
  lon: number;
  visits: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

export function Globe({ points, focus }: { points: GlobePoint[]; focus?: { lat: number; lon: number } | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointsRef = useRef(points);
  const focusRef = useRef(focus);
  pointsRef.current = points;
  focusRef.current = focus;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dark = document.documentElement.dataset.theme === "dark";
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.offsetWidth;

    const markers = () => {
      const list = pointsRef.current;
      const max = Math.max(1, ...list.map((p) => p.visits));
      return list.map((p) => ({ location: [p.lat, p.lon] as [number, number], size: 0.012 + 0.04 * Math.sqrt(p.visits / max) }));
    };

    let phi = 0.6;
    let theta = 0.25;
    let dragging: { x: number; y: number; phi: number; theta: number } | null = null;
    const globe = createGlobe(canvas, {
      width: width * dpr,
      height: width * dpr,
      devicePixelRatio: dpr,
      phi,
      theta,
      dark: dark ? 1 : 0,
      diffuse: 1.2,
      mapSamples: 16000,
      mapBrightness: dark ? 6 : 8,
      mapBaseBrightness: dark ? 0 : 0.05,
      baseColor: dark ? [0.32, 0.35, 0.43] : [0.97, 0.96, 0.93],
      markerColor: [0.39, 0.58, 0.93],
      glowColor: dark ? [0.22, 0.3, 0.5] : [0.85, 0.89, 0.97],
      markers: markers(),
      opacity: 0.95,
    });

    let frame = 0;
    let lastCount = -1;
    const tick = () => {
      const f = focusRef.current;
      if (f && !dragging) {
        // Ease toward the focused city.
        const targetPhi = -rad(f.lon) - Math.PI / 2;
        const targetTheta = rad(f.lat) * 0.6;
        let d = targetPhi - phi;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        phi += d * 0.08;
        theta += (targetTheta - theta) * 0.08;
      } else if (!dragging && !reduce) {
        phi += 0.0035;
      }
      const update: Parameters<typeof globe.update>[0] = { phi, theta };
      if (pointsRef.current.length !== lastCount) {
        lastCount = pointsRef.current.length;
        update.markers = markers();
      }
      globe.update(update);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const onDown = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY, phi, theta };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      phi = dragging.phi + (e.clientX - dragging.x) / 200;
      theta = Math.max(-1, Math.min(1, dragging.theta + (e.clientY - dragging.y) / 300));
    };
    const onUp = () => {
      dragging = null;
      canvas.style.cursor = "grab";
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    const ro = new ResizeObserver(() => {
      width = canvas.offsetWidth;
      globe.update({ width: width * dpr, height: width * dpr });
    });
    ro.observe(canvas);
    requestAnimationFrame(() => (canvas.style.opacity = "1"));

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      globe.destroy();
    };
  }, []);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      <div aria-hidden className="pointer-events-none absolute inset-[12%] rounded-full bg-accent opacity-[0.12] blur-3xl" />
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Globe with ${points.length} visitor locations`}
        className="relative size-full cursor-grab opacity-0 transition-opacity duration-1000 [contain:layout_paint_size]"
        style={{ touchAction: "none" }}
      />
    </div>
  );
}
