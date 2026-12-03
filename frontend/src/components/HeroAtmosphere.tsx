import { useEffect, useRef } from 'react';
import type { CpcbBandLabel } from '../lib/todayBriefing';

interface HeroAtmosphereProps {
  naqiIndex: number;
  bandLabel: CpcbBandLabel;
  windKph: number;
}

interface Particle {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  speedMul: number;
  driftY: number;
}

const BAND_RGB: Record<CpcbBandLabel, string> = {
  Good: '16, 185, 129',
  Satisfactory: '132, 204, 22',
  Moderate: '245, 158, 11',
  Poor: '249, 115, 22',
  'Very Poor': '244, 63, 94',
  Severe: '220, 38, 38',
};

/**
 * Lightweight, contained atmospheric particle & wind-flow layer for the Hero card.
 * Automatically pauses when the tab is hidden and respects `prefers-reduced-motion`.
 */
export function HeroAtmosphere({
  naqiIndex,
  bandLabel,
  windKph,
}: HeroAtmosphereProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rgb = BAND_RGB[bandLabel];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    if (motionQuery?.matches) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }

    const count = Math.min(46, Math.max(14, Math.round(14 + naqiIndex / 14)));
    const baseSpeed = Math.min(2.1, Math.max(0.25, windKph / 12));

    let width = 0;
    let height = 0;
    let rafId = 0;
    let particles: Particle[] = [];

    const resize = (): void => {
      const parent = canvas.parentElement;
      if (parent === null) {
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent.clientWidth;
      height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      particles = Array.from({ length: count }, () => ({
        x: Math.random() * Math.max(1, width),
        y: Math.random() * Math.max(1, height),
        radius: 1.2 + Math.random() * 2.1,
        alpha: 0.12 + Math.random() * 0.24,
        speedMul: 0.55 + Math.random() * 0.9,
        driftY: (Math.random() - 0.5) * 0.22,
      }));
    };

    const draw = (): void => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.x += baseSpeed * p.speedMul;
        p.y += p.driftY;
        if (p.x > width + 8) {
          p.x = -8;
          p.y = Math.random() * height;
        }
        if (p.y < -8) {
          p.y = height + 8;
        } else if (p.y > height + 8) {
          p.y = -8;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${p.alpha})`;
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(draw);
    };

    const start = (): void => {
      if (rafId === 0 && !document.hidden) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const handleVisibility = (): void => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        start();
      }
    };

    resize();
    start();

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [naqiIndex, rgb, windKph]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"
    >
      <div
        style={{
          background: `radial-gradient(circle at 85% 18%, rgba(${rgb}, 0.16), transparent 62%)`,
        }}
        className="absolute inset-0"
      />
      <canvas ref={canvasRef} className="h-full w-full opacity-90" />
      <div className="absolute inset-0 bg-gradient-to-br from-card/85 via-card/70 to-card/90" />
    </div>
  );
}
