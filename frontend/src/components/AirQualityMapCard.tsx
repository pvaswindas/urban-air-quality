import { useEffect, useMemo, useState } from 'react';
import { Expand, MapPin, Navigation, Radio } from 'lucide-react';
import { fetchMapStations } from '../lib/api';
import { getCpcbBandMeta } from '../lib/todayBriefing';
import type { ConditionsResponse, MapStation } from '../types/conditions';

interface AirQualityMapCardProps {
  conditions: ConditionsResponse;
  onOpenFullMap: (
    initialStations: MapStation[],
    selectedStation?: MapStation,
  ) => void;
}

/**
 * Lazy-loaded stylized vector map preview card for TodayView.
 * Never initializes WebGL until the user clicks "Open Full Map" / "Expand".
 */
export function AirQualityMapCard({
  conditions,
  onOpenFullMap,
}: AirQualityMapCardProps): JSX.Element {
  const lat = conditions.location.lat;
  const lon = conditions.location.lon;

  const [stations, setStations] = useState<MapStation[]>([]);
  const [degradedNotice, setDegradedNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);

    fetchMapStations(
      {
        minLat: Math.max(-89.5, lat - 0.25),
        minLon: Math.max(-179.5, lon - 0.25),
        maxLat: Math.min(89.5, lat + 0.25),
        maxLon: Math.min(179.5, lon + 0.25),
        centerLat: lat,
        centerLon: lon,
      },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) {
          return;
        }
        setStations(res.stations);
        setDegradedNotice(res.degraded ? res.notice : null);
        setIsLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return;
        }
        setStations([]);
        setDegradedNotice('Modelled regional estimate · No ground sensor in view');
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon]);

  const topThreeStations = useMemo(() => stations.slice(0, 3), [stations]);
  const centerBand = getCpcbBandMeta(conditions.naqi.index);

  // Project station positions cleanly into [12%, 88%] viewport bounds for the stylized preview
  const projectedDots = useMemo(() => {
    return stations.slice(0, 8).map((st) => {
      const dx = (st.lon - lon) / 0.25;
      const dy = (lat - st.lat) / 0.25;
      const xPct = Math.max(12, Math.min(88, 50 + dx * 38));
      const yPct = Math.max(16, Math.min(84, 50 + dy * 34));
      return {
        station: st,
        xPct,
        yPct,
        band: getCpcbBandMeta(st.naqi),
      };
    });
  }, [stations, lat, lon]);

  const renderVectorBackdrop = (isCompact: boolean): JSX.Element => (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-line bg-elevated/70 ${
        isCompact ? 'h-[180px]' : 'h-[320px]'
      }`}
    >
      {/* Stylized vector street grid + topographical rings */}
      <svg
        viewBox="0 0 600 320"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full text-ink/10"
      >
        <defs>
          <pattern
            id={`grid-${isCompact ? 'm' : 'd'}`}
            width="48"
            height="48"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="600" height="320" fill={`url(#grid-${isCompact ? 'm' : 'd'})`} />
        <path
          d="M -20 250 Q 180 180 340 220 T 620 90"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <path
          d="M 60 -10 Q 210 140 290 165 T 490 340"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <circle
          cx="300"
          cy="160"
          r="95"
          fill={centerBand.barColor}
          fillOpacity="0.14"
        />
        <circle
          cx="300"
          cy="160"
          r="46"
          fill={centerBand.barColor}
          fillOpacity="0.22"
        />
      </svg>

      {/* Nearby station dots */}
      {projectedDots.map(({ station, xPct, yPct, band }) => (
        <span
          key={station.id}
          title={`${station.name}: NAQI ${station.naqi}`}
          style={{ left: `${xPct}%`, top: `${yPct}%` }}
          className="absolute -translate-x-1/2 -translate-y-1/2"
        >
          <span
            style={{ backgroundColor: band.barColor }}
            className="flex h-6 min-w-[24px] items-center justify-center rounded-full border border-card px-1.5 font-display text-[10px] font-bold text-slate-950 shadow-sm"
          >
            {station.naqi}
          </span>
        </span>
      ))}

      {/* Active location center pin */}
      <span
        style={{ left: '50%', top: '50%' }}
        className="absolute -translate-x-1/2 -translate-y-1/2"
      >
        <span className="relative flex h-4 w-4 items-center justify-center">
          <span
            style={{ backgroundColor: centerBand.barColor }}
            className="absolute inline-flex h-7 w-7 animate-ping rounded-full opacity-35"
          />
          <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-card bg-accent shadow" />
        </span>
      </span>

      {/* Floating top-left city / status pill */}
      <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-line bg-card/90 px-3 py-1 text-[11px] font-semibold text-ink shadow-sm backdrop-blur-sm">
        <MapPin className="h-3 w-3 text-accent-text" />
        <span className="max-w-[160px] truncate">{conditions.location.name}</span>
        <span className="text-ink-muted">·</span>
        <span className="tabular-nums">{conditions.naqi.index}</span>
      </div>

      {/* Desktop Open Full Map button */}
      {!isCompact && (
        <button
          type="button"
          data-testid="open-full-map-btn"
          onClick={() => onOpenFullMap(stations)}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink shadow-md transition hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Expand className="h-3.5 w-3.5" />
          <span>Open Full Map</span>
        </button>
      )}
    </div>
  );

  return (
    <section
      aria-labelledby="air-quality-map-heading"
      className="surface-card rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      {/* Mobile Header + Compact 180px Preview Card */}
      <div className="space-y-3 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Navigation className="h-4 w-4 text-accent-text" />
            <h2
              id="air-quality-map-heading-mobile"
              className="font-display text-xs font-bold uppercase tracking-wider text-ink-muted"
            >
              AIR QUALITY MAP
            </h2>
          </div>

          <button
            type="button"
            data-testid="mobile-expand-map-btn"
            onClick={() => onOpenFullMap(stations)}
            className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-ink"
          >
            <Expand className="h-3 w-3" />
            <span>Expand</span>
          </button>
        </div>

        <button
          type="button"
          aria-label="Open full-screen air quality map"
          onClick={() => onOpenFullMap(stations)}
          className="block w-full text-left"
        >
          {renderVectorBackdrop(true)}
        </button>

        <p className="text-xs text-ink-muted">
          {isLoading
            ? 'Checking nearby ground sensors...'
            : stations.length > 0
              ? `${stations.length} nearby ground ${stations.length === 1 ? 'sensor' : 'sensors'} · Tap to explore live map`
              : 'Modelled regional estimate · Tap to explore live map'}
        </p>
      </div>

      {/* Desktop 12-Column Split: 8-col Map Preview + 4-col Nearby Ground Sensors */}
      <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5">
        <div className="space-y-3 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Navigation className="h-4 w-4 text-accent-text" />
              <h2
                id="air-quality-map-heading"
                className="font-display text-sm font-bold uppercase tracking-wider text-ink-muted"
              >
                Air Quality Map
              </h2>
            </div>
            <span className="text-xs text-ink-muted">
              Click map or sensors to inspect stations in fullscreen
            </span>
          </div>

          <div
            role="button"
            tabIndex={0}
            aria-label="Open full-screen air quality map"
            onClick={() => onOpenFullMap(stations)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenFullMap(stations);
              }
            }}
            className="cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {renderVectorBackdrop(false)}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-line bg-elevated/45 p-4 lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                NEARBY GROUND SENSORS
              </h3>
              <Radio className="h-3.5 w-3.5 text-emerald-500" />
            </div>

            {isLoading ? (
              <div className="space-y-2">
                <div className="skeleton-shimmer h-14 rounded-xl border border-line" />
                <div className="skeleton-shimmer h-14 rounded-xl border border-line" />
              </div>
            ) : topThreeStations.length > 0 ? (
              <div className="space-y-2">
                {topThreeStations.map((st) => {
                  const band = getCpcbBandMeta(st.naqi);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onOpenFullMap(stations, st)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2.5 text-left transition hover:border-accent/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink">
                          {st.name}
                        </p>
                        <p className="tabular-nums mt-0.5 text-[11px] text-ink-muted">
                          {st.distance_km} km away
                          {st.pm2_5 !== null ? ` · PM2.5 ${st.pm2_5} µg/m³` : ''}
                        </p>
                      </div>
                      <span
                        className={`tabular-nums shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${band.badgeClass}`}
                      >
                        {st.naqi}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-line bg-card p-3.5 text-xs text-ink-muted">
                <p className="font-semibold text-ink">
                  {degradedNotice ??
                    'Modelled regional estimate · No ground sensor in view'}
                </p>
                <p className="mt-1">
                  Open the full map to pan across nearby cities and check
                  station coverage.
                </p>
              </div>
            )}
          </div>

          <p className="mt-3 border-t border-line pt-2.5 text-[11px] leading-relaxed text-ink-muted">
            Hourly ground sensor readings · Fallback to modelled regional data
            when sensors are offline.
          </p>
        </div>
      </div>
    </section>
  );
}
