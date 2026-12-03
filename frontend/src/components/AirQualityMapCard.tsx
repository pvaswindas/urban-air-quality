import { useEffect, useMemo, useState } from 'react';
import { Expand, MapPin, Navigation, Radio } from 'lucide-react';
import { fetchMapStations } from '../lib/api';
import { useTheme } from '../lib/theme';
import { getCpcbBandMeta } from '../lib/todayBriefing';
import type {
  ConditionsResponse,
  MapHeatmapPoint,
  MapStation,
} from '../types/conditions';

interface AirQualityMapCardProps {
  conditions: ConditionsResponse;
  onOpenFullMap: (
    initialStations: MapStation[],
    selectedStation?: MapStation,
  ) => void;
}

const PREVIEW_TILE_ZOOM = 11;

function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * 2 ** zoom;
}

function latToTileY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.05, Math.min(85.05, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    2 ** zoom
  );
}

/**
 * Lightweight raster-tile Air Quality Map preview card for TodayView.
 * Uses a 3x2 grid of CARTO PNG tiles with zero WebGL until "Open Full Map" is clicked.
 */
export function AirQualityMapCard({
  conditions,
  onOpenFullMap,
}: AirQualityMapCardProps): JSX.Element {
  const { resolvedTheme } = useTheme();
  const lat = conditions.location.lat;
  const lon = conditions.location.lon;

  const [stations, setStations] = useState<MapStation[]>([]);
  const [heatmapPoints, setHeatmapPoints] = useState<MapHeatmapPoint[]>([]);
  const [degradedNotice, setDegradedNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [tileFailed, setTileFailed] = useState<boolean>(false);

  useEffect(() => {
    setTileFailed(false);
  }, [lat, lon, resolvedTheme]);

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
        setHeatmapPoints(res.heatmap_points ?? []);
        setDegradedNotice(res.degraded ? res.notice : null);
        setIsLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return;
        }
        setStations([]);
        setHeatmapPoints([]);
        setDegradedNotice('Modelled regional estimate · No ground sensor in view');
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [lat, lon]);

  const topThreeStations = useMemo(() => stations.slice(0, 3), [stations]);
  const centerBand = getCpcbBandMeta(conditions.naqi.index);
  const isDarkMap = resolvedTheme !== 'light';

  const tileGrid = useMemo(() => {
    const n = 2 ** PREVIEW_TILE_ZOOM;
    const centerX = lonToTileX(lon, PREVIEW_TILE_ZOOM);
    const centerY = latToTileY(lat, PREVIEW_TILE_ZOOM);
    const baseX = Math.floor(centerX);
    const baseY = Math.floor(centerY);
    const fracY = centerY - baseY;

    const startX = baseX - 1;
    const startY = fracY < 0.5 ? baseY - 1 : baseY;

    const tiles: Array<{ key: string; url: string }> = [];
    for (let row = 0; row < 2; row += 1) {
      const ty = Math.max(0, Math.min(n - 1, startY + row));
      for (let col = 0; col < 3; col += 1) {
        const tx = (((startX + col) % n) + n) % n;
        tiles.push({
          key: `${PREVIEW_TILE_ZOOM}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${PREVIEW_TILE_ZOOM}/${tx}/${ty}.png`,
        });
      }
    }

    const centerPixelX = (centerX - startX) * 256;
    const centerPixelY = (centerY - startY) * 256;

    const project = (
      ptLat: number,
      ptLon: number,
    ): { dxPx: number; dyPx: number } => {
      const px = (lonToTileX(ptLon, PREVIEW_TILE_ZOOM) - startX) * 256;
      const py = (latToTileY(ptLat, PREVIEW_TILE_ZOOM) - startY) * 256;
      return {
        dxPx: px - centerPixelX,
        dyPx: py - centerPixelY,
      };
    };

    return {
      tiles,
      centerPixelX,
      centerPixelY,
      project,
    };
  }, [lat, lon]);

  const projectedHeatmap = useMemo(() => {
    return heatmapPoints.map((pt, idx) => {
      const { dxPx, dyPx } = tileGrid.project(pt.lat, pt.lon);
      return {
        key: `hm-${idx}`,
        dxPx,
        dyPx,
        color: getCpcbBandMeta(pt.naqi).barColor,
      };
    });
  }, [heatmapPoints, tileGrid]);

  const projectedDots = useMemo(() => {
    const placed: Array<{
      station: MapStation;
      dxPx: number;
      dyPx: number;
      band: ReturnType<typeof getCpcbBandMeta>;
    }> = [];

    for (const st of stations.slice(0, 8)) {
      const { dxPx, dyPx } = tileGrid.project(st.lat, st.lon);
      if (Math.abs(dxPx) > 260 || Math.abs(dyPx) > 130) {
        continue;
      }

      // Avoid colliding directly with the active location pin or another station badge
      if (Math.hypot(dxPx, dyPx) < 26) {
        continue;
      }
      const collidesWithPlaced = placed.some(
        (other) => Math.hypot(dxPx - other.dxPx, dyPx - other.dyPx) < 28,
      );
      if (collidesWithPlaced) {
        continue;
      }

      placed.push({
        station: st,
        dxPx,
        dyPx,
        band: getCpcbBandMeta(st.naqi),
      });
    }
    return placed;
  }, [stations, tileGrid]);

  const renderPreviewCanvas = (isCompact: boolean): JSX.Element => (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-line bg-elevated/80 ${
        isCompact ? 'h-[180px]' : 'h-[320px]'
      }`}
    >
      {/* 3x2 Real OpenStreetMap Raster Tile Backdrop (exact 256x256 pixel grid) */}
      {!tileFailed && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: '768px',
            height: '512px',
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 256px)',
            gridTemplateRows: 'repeat(2, 256px)',
            transform: `translate(${-tileGrid.centerPixelX}px, ${-tileGrid.centerPixelY}px)`,
            ...(isDarkMap
              ? {
                  filter:
                    'invert(100%) hue-rotate(180deg) brightness(88%) contrast(92%) saturate(65%)',
                }
              : {}),
          }}
        >
          {tileGrid.tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.url}
              width={256}
              height={256}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setTileFailed(true)}
              className="block h-[256px] w-[256px] max-w-none select-none"
            />
          ))}
        </div>
      )}

      {/* Fallback atmospheric gradient if tiles are unavailable offline */}
      {tileFailed && (
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${centerBand.barColor}28, transparent 62%)`,
          }}
          className="absolute inset-0 bg-elevated"
        />
      )}

      {/* Soft translucent regional atmospheric tint */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {projectedHeatmap.map((hm) => (
          <span
            key={hm.key}
            style={{
              left: `calc(50% + ${hm.dxPx}px)`,
              top: `calc(50% + ${hm.dyPx}px)`,
              background: `radial-gradient(circle, ${hm.color}38 0%, ${hm.color}14 45%, transparent 72%)`,
            }}
            className="absolute h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full"
          />
        ))}
      </div>

      {/* Nearby non-colliding station dots */}
      {projectedDots.map(({ station, dxPx, dyPx, band }) => (
        <span
          key={station.id}
          title={`${station.name}: NAQI ${station.naqi}`}
          style={{
            left: `calc(50% + ${dxPx}px)`,
            top: `calc(50% + ${dyPx}px)`,
          }}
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
          {renderPreviewCanvas(true)}
        </button>

        <div className="text-xs text-ink-muted">
          {isLoading ? (
            <div className="flex items-center gap-2">
              <span className="skeleton-shimmer inline-block h-3 w-44 rounded" />
            </div>
          ) : stations.length > 0 ? (
            `${stations.length} nearby ground ${stations.length === 1 ? 'sensor' : 'sensors'} · Tap to explore live map`
          ) : (
            'Modelled regional estimate · Tap to explore live map'
          )}
        </div>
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
                AIR QUALITY MAP
              </h2>
            </div>
            <span className="text-xs text-ink-muted">
              {degradedNotice ?? 'Live OpenAQ ground sensors · Regional heatmap'}
            </span>
          </div>

          {renderPreviewCanvas(false)}

          <p className="text-[11px] text-ink-muted">
            Hourly ground sensor readings · Fallback to modelled regional data · © OpenStreetMap · OpenFreeMap
          </p>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-line bg-elevated/45 p-4 lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                NEARBY GROUND SENSORS
              </p>
              <Radio className="h-3.5 w-3.5 text-accent-text" />
            </div>

            {isLoading ? (
              <div className="space-y-2">
                <div className="skeleton-shimmer h-14 rounded-xl border border-line" />
                <div className="skeleton-shimmer h-14 rounded-xl border border-line" />
              </div>
            ) : topThreeStations.length > 0 ? (
              <ul className="space-y-2">
                {topThreeStations.map((st) => {
                  const band = getCpcbBandMeta(st.naqi);
                  return (
                    <li key={st.id}>
                      <button
                        type="button"
                        onClick={() => onOpenFullMap(stations, st)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-card p-3 text-left transition hover:border-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-ink">
                            {st.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-muted">
                            {st.distance_km} km away · {band.label}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 font-display text-xs font-bold tabular-nums ${band.badgeClass}`}
                        >
                          {st.naqi}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-xl border border-dashed border-line bg-card/60 p-4 text-xs leading-relaxed text-ink-muted">
                {degradedNotice ??
                  'Modelled regional estimate · No ground sensor in view'}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenFullMap(stations)}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-ink transition hover:border-accent hover:text-accent-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            {stations.length > 3
              ? `Inspect all ${stations.length} stations →`
              : 'Explore regional map →'}
          </button>
        </div>
      </div>
    </section>
  );
}
