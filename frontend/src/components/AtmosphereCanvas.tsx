import { useEffect, useRef } from 'react';
import type { ColdAlertTier } from '../types/conditions';

interface AtmosphereCanvasProps {
  naqiIndex: number;
  windKph: number;
  coldAlert: ColdAlertTier;
}

interface Particle3D {
  x: number;
  y: number;
  z: number;
  radius: number;
  speedOffset: number;
  isIce: boolean;
}

interface Palette {
  primaryRgb: string;
  secondaryRgb: string;
  glowRgb: string;
}

function getAtmospherePalette(
  naqiIndex: number,
  coldAlert: ColdAlertTier,
): Palette {
  if (naqiIndex <= 100) {
    return {
      primaryRgb: coldAlert !== 'none' ? '56, 189, 248' : '45, 212, 191',
      secondaryRgb: '16, 185, 129',
      glowRgb: coldAlert !== 'none' ? '14, 165, 233' : '20, 184, 166',
    };
  }
  if (naqiIndex <= 200) {
    return {
      primaryRgb: '251, 191, 36',
      secondaryRgb: '245, 158, 11',
      glowRgb: '217, 119, 6',
    };
  }
  if (naqiIndex <= 300) {
    return {
      primaryRgb: '251, 146, 60',
      secondaryRgb: '234, 88, 12',
      glowRgb: '234, 88, 12',
    };
  }
  return {
    primaryRgb: '244, 63, 94',
    secondaryRgb: '225, 29, 72',
    glowRgb: '190, 18, 60',
  };
}

/**
 * Lightweight 60fps HTML5 Canvas 3D particle & atmospheric orb visualization.
 *
 * Uses 3D perspective projection with mouse parallax and respects
 * `prefers-reduced-motion`, adapting density, drift speed, and color to live
 * NAQI, wind speed, and cold-alert conditions.
 */
export function AtmosphereCanvas({
  naqiIndex,
  windKph,
  coldAlert,
}: AtmosphereCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    const particleCount = Math.min(
      110,
      Math.max(28, Math.round(28 + (naqiIndex / 500) * 82)),
    );
    const palette = getAtmospherePalette(naqiIndex, coldAlert);
    const baseSpeed = 0.002 + Math.min(0.012, windKph * 0.00028);

    const particles: Particle3D[] = Array.from(
      { length: particleCount },
      (_, idx) => {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const r = 65 + Math.random() * 85;
        return {
          x: r * Math.sin(phi) * Math.cos(theta),
          y: r * Math.sin(phi) * Math.sin(theta),
          z: r * Math.cos(phi),
          radius: 1.2 + Math.random() * 2.2,
          speedOffset: 0.6 + Math.random() * 0.8,
          isIce: coldAlert !== 'none' && idx % 3 === 0,
        };
      },
    );

    let width = 0;
    let height = 0;
    const resize = (): void => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let angleY = 0;
    let angleX = 0;
    let rafId = 0;

    const renderFrame = (): void => {
      ctx.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const fov = 260;

      // Restrained ambient atmospheric orb glow for WCAG AA foreground contrast
      const orbRadius = Math.min(width, height) * 0.44;
      const grad = ctx.createRadialGradient(
        cx + pointerRef.current.x * 10,
        cy + pointerRef.current.y * 10,
        orbRadius * 0.1,
        cx,
        cy,
        orbRadius,
      );
      grad.addColorStop(0, `rgba(${palette.glowRgb}, 0.18)`);
      grad.addColorStop(0.6, `rgba(${palette.primaryRgb}, 0.06)`);
      grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius, 0, Math.PI * 2);
      ctx.fill();

      if (!reducedMotion) {
        angleY += baseSpeed;
        angleX += baseSpeed * 0.35;
      }

      const targetX = angleX + pointerRef.current.y * 0.25;
      const targetY = angleY + pointerRef.current.x * 0.35;
      const cosY = Math.cos(targetY);
      const sinY = Math.sin(targetY);
      const cosX = Math.cos(targetX);
      const sinX = Math.sin(targetX);

      for (const p of particles) {
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.z * cosY + p.x * sinY;
        const y2 = p.y * cosX - z1 * sinX;
        const z2 = z1 * cosX + p.y * sinX;

        const depth = fov / (fov + z2 + 120);
        if (depth <= 0) {
          continue;
        }
        const sx = cx + x1 * depth;
        const sy = cy + y2 * depth;
        const size = Math.max(0.7, p.radius * depth);
        const alpha = Math.min(0.45, Math.max(0.1, depth * 0.42));

        const rgb = p.isIce
          ? '186, 230, 253'
          : p.speedOffset > 1.0
            ? palette.primaryRgb
            : palette.secondaryRgb;

        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, size, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    const handlePointerMove = (event: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      pointerRef.current = {
        x: ((event.clientX - rect.left) / rect.width - 0.5) * 2,
        y: ((event.clientY - rect.top) / rect.height - 0.5) * 2,
      };
    };

    canvas.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      canvas.removeEventListener('pointermove', handlePointerMove);
    };
  }, [naqiIndex, windKph, coldAlert]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-auto absolute inset-0 h-full w-full"
    />
  );
}
