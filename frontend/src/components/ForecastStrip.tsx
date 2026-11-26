import { useState } from 'react';
import type { HourlyWindow } from '../types/conditions';

interface ForecastStripProps {
  hourlyWindow: HourlyWindow;
}

const WHO_THRESHOLD = 15;

function formatHourLabel(isoTime: string): string {
  const match = /T(\d{2}:\d{2})/.exec(isoTime);
  return match !== null ? match[1] : isoTime.slice(-5);
}

/**
 * Interactive 24-hour PM2.5 bar chart with hover/tap scrubbing tooltip,
 * WHO 24h threshold line (15 ug/m3), and Best/Worst outdoor window callouts.
 */
export function ForecastStrip({
  hourlyWindow,
}: ForecastStripProps): JSX.Element {
  const points = hourlyWindow.hourly_pm25_24h;
  const best = hourlyWindow.best_outdoor_window;
  const worst = hourlyWindow.worst_smog_window;
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <section
        aria-labelledby="forecast-heading"
        className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur-md"
      >
        <h2
          id="forecast-heading"
          className="text-base font-semibold text-white"
        >
          24-hour PM2.5 forecast
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          Hourly PM2.5 forecast data is temporarily unavailable.
        </p>
      </section>
    );
  }

  const maxPm = Math.max(60, ...points.map((pt) => pt.pm2_5));
  const chartWidth = 640;
  const chartHeight = 148;
  const barGap = 4;
  const barWidth = Math.max(
    8,
    (chartWidth - barGap * (points.length - 1)) / points.length,
  );
  const whoY = Math.max(
    8,
    chartHeight - Math.round((WHO_THRESHOLD / maxPm) * (chartHeight - 18)),
  );
  const activePoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < points.length
      ? points[activeIndex]
      : null;

  return (
    <section
      aria-labelledby="forecast-heading"
      className="bento-tilt rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-md sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="forecast-heading"
            className="text-base font-semibold text-white sm:text-lg"
          >
            24-hour PM2.5 forecast
          </h2>
          <p className="text-xs text-slate-400">
            Hover or tap any bar to inspect hourly PM2.5 and temperature
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-200">
          {activePoint !== null ? (
            <span>
              <strong className="text-teal-300">
                {formatHourLabel(activePoint.time)}
              </strong>
              {' · '}
              {activePoint.pm2_5} µg/m³
              {activePoint.temp_c !== null
                ? ` · ${activePoint.temp_c}°C`
                : ''}
            </span>
          ) : (
            <span className="text-slate-400">
              WHO 24h guideline: {WHO_THRESHOLD} µg/m³
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {best !== null && (
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            <span className="font-semibold text-emerald-300">
              Best outdoor window:
            </span>{' '}
            {formatHourLabel(best.start_time)}–{formatHourLabel(best.end_time)}{' '}
            (~{best.avg_pm25} µg/m³)
          </div>
        )}
        {worst !== null && (
          <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <span className="font-semibold text-rose-300">
              Worst smog window:
            </span>{' '}
            {formatHourLabel(worst.start_time)}–{formatHourLabel(worst.end_time)}{' '}
            (~{worst.avg_pm25} µg/m³)
          </div>
        )}
      </div>

      <div className="mt-4 overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight + 24}`}
          role="img"
          aria-label="Interactive 24-hour PM2.5 forecast bar chart"
          className="h-44 w-full min-w-[340px]"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <line
            x1={0}
            y1={whoY}
            x2={chartWidth}
            y2={whoY}
            stroke="rgba(45, 212, 191, 0.55)"
            strokeDasharray="4 4"
            strokeWidth={1.2}
          />
          <text
            x={4}
            y={Math.max(12, whoY - 4)}
            className="fill-teal-300 text-[10px]"
          >
            WHO {WHO_THRESHOLD} µg/m³
          </text>

          {points.map((pt, idx) => {
            const x = idx * (barWidth + barGap);
            const height = Math.max(
              5,
              Math.round((pt.pm2_5 / maxPm) * (chartHeight - 18)),
            );
            const y = chartHeight - height;

            const isBest =
              best !== null &&
              (pt.time === best.start_time || pt.time === best.end_time);
            const isWorst =
              worst !== null &&
              (pt.time === worst.start_time || pt.time === worst.end_time);
            const isActive = activeIndex === idx;

            const fillClass = isBest
              ? 'fill-emerald-400'
              : isWorst
                ? 'fill-rose-500'
                : pt.pm2_5 > 90
                  ? 'fill-amber-400'
                  : 'fill-sky-400';

            return (
              <g
                key={pt.time}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => setActiveIndex(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={height}
                  rx={4}
                  opacity={activeIndex === null || isActive ? 1 : 0.45}
                  className={`${fillClass} transition-opacity duration-150`}
                />
                {idx % 4 === 0 && (
                  <text
                    x={x + barWidth / 2}
                    y={chartHeight + 16}
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px]"
                  >
                    {formatHourLabel(pt.time)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
