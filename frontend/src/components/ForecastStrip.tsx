import type { HourlyWindow } from '../types/conditions';

interface ForecastStripProps {
  hourlyWindow: HourlyWindow;
}

function formatHourLabel(isoTime: string): string {
  const match = /T(\d{2}:\d{2})/.exec(isoTime);
  return match !== null ? match[1] : isoTime.slice(-5);
}

/**
 * Renders a responsive 24-hour PM2.5 SVG bar chart highlighting the best
 * outdoor window and worst smog window.
 */
export function ForecastStrip({
  hourlyWindow,
}: ForecastStripProps): JSX.Element {
  const points = hourlyWindow.hourly_pm25_24h;
  const best = hourlyWindow.best_outdoor_window;
  const worst = hourlyWindow.worst_smog_window;

  if (points.length === 0) {
    return (
      <section
        aria-labelledby="forecast-heading"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      >
        <h2
          id="forecast-heading"
          className="text-base font-semibold text-slate-900 sm:text-lg"
        >
          24-hour PM2.5 forecast
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Hourly PM2.5 forecast data is temporarily unavailable.
        </p>
      </section>
    );
  }

  const maxPm = Math.max(60, ...points.map((pt) => pt.pm2_5));
  const chartWidth = 600;
  const chartHeight = 140;
  const barGap = 4;
  const barWidth = Math.max(
    8,
    (chartWidth - barGap * (points.length - 1)) / points.length,
  );

  return (
    <section
      aria-labelledby="forecast-heading"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="forecast-heading"
          className="text-base font-semibold text-slate-900 sm:text-lg"
        >
          24-hour PM2.5 forecast
        </h2>
        <span className="text-xs text-slate-500">WHO 24h guideline: 15 µg/m³</span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {best !== null && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            <span className="font-semibold">Best outdoor window:</span>{' '}
            {formatHourLabel(best.start_time)}–{formatHourLabel(best.end_time)} (~
            {best.avg_pm25} µg/m³)
          </div>
        )}
        {worst !== null && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <span className="font-semibold">Worst smog window:</span>{' '}
            {formatHourLabel(worst.start_time)}–{formatHourLabel(worst.end_time)} (~
            {worst.avg_pm25} µg/m³)
          </div>
        )}
      </div>

      <div className="mt-4 overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight + 22}`}
          role="img"
          aria-label="24-hour PM2.5 forecast bar chart"
          className="h-40 w-full min-w-[320px]"
        >
          {points.map((pt, idx) => {
            const x = idx * (barWidth + barGap);
            const height = Math.max(
              4,
              Math.round((pt.pm2_5 / maxPm) * (chartHeight - 16)),
            );
            const y = chartHeight - height;

            const isBest =
              best !== null &&
              (pt.time === best.start_time || pt.time === best.end_time);
            const isWorst =
              worst !== null &&
              (pt.time === worst.start_time || pt.time === worst.end_time);

            const fillClass = isBest
              ? 'fill-emerald-500'
              : isWorst
                ? 'fill-rose-500'
                : pt.pm2_5 > 90
                  ? 'fill-amber-500'
                  : 'fill-sky-500';

            return (
              <g key={pt.time}>
                <rect
                  x={x}
                  y={y}
                  width={barWidth}
                  height={height}
                  rx={3}
                  className={fillClass}
                >
                  <title>
                    {`${formatHourLabel(pt.time)}: ${pt.pm2_5} µg/m³`}
                  </title>
                </rect>
                {idx % 4 === 0 && (
                  <text
                    x={x + barWidth / 2}
                    y={chartHeight + 15}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px]"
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
