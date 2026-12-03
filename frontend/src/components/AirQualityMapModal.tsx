import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import {
  Crosshair,
  MapPin,
  Minus,
  Plus,
  Sparkles,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import {
  LocationAutocomplete,
  formatCandidateLabel,
} from './LocationAutocomplete';
import { fetchMapStations } from '../lib/api';
import { useDisplayPreferences } from '../lib/preferences';
import { useTheme } from '../lib/theme';
import { getCpcbBandMeta } from '../lib/todayBriefing';
import type {
  ConditionsResponse,
  LocationCandidate,
  MapHeatmapPoint,
  MapStation,
} from '../types/conditions';

interface AirQualityMapModalProps {
  conditions: ConditionsResponse;
  initialStations: MapStation[];
  initialSelectedStation: MapStation | null;
  onClose: () => void;
  onRecenterGps: () => void;
  onAskAssistantAboutArea: (areaName: string, naqi: number) => void;
}

const OPENFREEMAP_STYLES = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
} as const;

const CPCB_LEGEND: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'Good', color: '#10b981' },
  { label: 'Satisfactory', color: '#84cc16' },
  { label: 'Moderate', color: '#f59e0b' },
  { label: 'Poor', color: '#f97316' },
  { label: 'Very Poor', color: '#f43f5e' },
  { label: 'Severe', color: '#dc2626' },
];

function checkWebGlAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      probe.getContext('webgl2') ??
      probe.getContext('webgl') ??
      probe.getContext('experimental-webgl');
    return gl !== null;
  } catch {
    return false;
  }
}

function getAdvisoryLine(naqi: number): string {
  if (naqi <= 50) {
    return 'Clean air around this station. Great for outdoor exercise and home ventilation.';
  }
  if (naqi <= 100) {
    return 'Satisfactory air. Comfortable for most adults; keep sensitive lungs comfortable.';
  }
  if (naqi <= 200) {
    return 'Moderate haze. Sensitive groups should shorten heavy outdoor exertion and carry an N95.';
  }
  if (naqi <= 300) {
    return 'Poor air quality. Wear a fitted N95 mask outside and run indoor HEPA filtration.';
  }
  if (naqi <= 400) {
    return 'Very Poor air. Avoid outdoor workouts, seal windows, and wear N95 outdoors.';
  }
  return 'Severe air hazard. Stay indoors with filtered air and avoid outdoor exposure.';
}

function isDarkBadgeText(naqi: number): boolean {
  return naqi <= 200;
}

function boostDarkBasemapContrast(map: maplibregl.Map): void {
  const style = map.getStyle();
  if (!style?.layers) {
    return;
  }
  for (const layer of style.layers) {
    const id = layer.id.toLowerCase();
    try {
      if (layer.type === 'background') {
        map.setPaintProperty(layer.id, 'background-color', '#141b26');
      } else if (
        layer.type === 'fill' &&
        (id.includes('water') || id.includes('ocean') || id.includes('lake'))
      ) {
        map.setPaintProperty(layer.id, 'fill-color', '#0b1628');
      } else if (
        layer.type === 'line' &&
        (id.includes('water') || id.includes('river') || id.includes('canal'))
      ) {
        map.setPaintProperty(layer.id, 'line-color', '#0b1628');
      } else if (
        layer.type === 'fill' &&
        (id.includes('land') || id.includes('park') || id.includes('earth'))
      ) {
        map.setPaintProperty(layer.id, 'fill-color', '#141b26');
      } else if (layer.type === 'line' && id.includes('motorway')) {
        map.setPaintProperty(layer.id, 'line-color', '#92623a');
      } else if (
        layer.type === 'line' &&
        (id.includes('trunk') || id.includes('primary'))
      ) {
        map.setPaintProperty(layer.id, 'line-color', '#64748b');
      } else if (layer.type === 'symbol' && id.includes('place')) {
        map.setPaintProperty(layer.id, 'text-color', '#cbd5e1');
        map.setPaintProperty(layer.id, 'text-halo-color', '#0d1320');
        map.setPaintProperty(layer.id, 'text-halo-width', 1.5);
      }
    } catch {
      // Ignore layers whose paint properties differ from standard schema.
    }
  }
}

function buildHeatmapGeoJson(
  points: MapHeatmapPoint[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: points.map((pt, idx) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [pt.lon, pt.lat],
      },
      properties: {
        id: idx,
        naqi: pt.naqi,
        color: getCpcbBandMeta(pt.naqi).barColor,
      },
    })),
  };
}

/**
 * Lazy-mounted full-screen MapLibre GL JS overlay with theme-aware OpenFreeMap basemaps,
 * zoom clamping (5-12), 400ms debounced moveend caching, and clean non-WebGL fallback.
 */
export function AirQualityMapModal({
  conditions,
  initialStations,
  initialSelectedStation,
  onClose,
  onRecenterGps,
  onAskAssistantAboutArea,
}: AirQualityMapModalProps): JSX.Element {
  const { resolvedTheme } = useTheme();
  const { formatTemp } = useDisplayPreferences();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stationMarkersRef = useRef<Map<number, maplibregl.Marker>>(new Map());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  const [webglSupported] = useState<boolean>(() => checkWebGlAvailable());
  const [mapInitFailed, setMapInitFailed] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(10);
  const [viewCenter, setViewCenter] = useState<{
    lat: number;
    lon: number;
    label: string;
  }>({
    lat: conditions.location.lat,
    lon: conditions.location.lon,
    label: conditions.location.name,
  });

  const [stations, setStations] = useState<MapStation[]>(initialStations);
  const [heatmapPoints, setHeatmapPoints] = useState<MapHeatmapPoint[]>([]);
  const [selectedStation, setSelectedStation] = useState<MapStation | null>(
    initialSelectedStation ?? initialStations[0] ?? null,
  );
  const [degradedNotice, setDegradedNotice] = useState<string | null>(
    initialStations.length === 0
      ? 'Modelled regional estimate · No ground sensor in view'
      : null,
  );
  const [searchValue, setSearchValue] = useState<string>('');

  const stationsRef = useRef<MapStation[]>(stations);
  stationsRef.current = stations;
  const heatmapRef = useRef<MapHeatmapPoint[]>(heatmapPoints);
  heatmapRef.current = heatmapPoints;

  const basemapStyle =
    resolvedTheme === 'light'
      ? OPENFREEMAP_STYLES.light
      : OPENFREEMAP_STYLES.dark;

  // Escape key closes overlay
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const loadViewportStations = useCallback(
    (bounds: {
      minLat: number;
      minLon: number;
      maxLat: number;
      maxLon: number;
      centerLat: number;
      centerLon: number;
    }) => {
      if (fetchAbortRef.current !== null) {
        fetchAbortRef.current.abort();
      }
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      fetchMapStations(bounds, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) {
            return;
          }
          setStations(res.stations);
          setHeatmapPoints(res.heatmap_points ?? []);
          setDegradedNotice(res.degraded ? res.notice : null);
          setSelectedStation((prev) => {
            if (prev !== null) {
              const refreshed = res.stations.find((s) => s.id === prev.id);
              if (refreshed !== undefined) {
                return refreshed;
              }
            }
            return res.stations[0] ?? null;
          });
        })
        .catch(() => {
          if (controller.signal.aborted) {
            return;
          }
          setDegradedNotice(
            'Modelled regional estimate · No ground sensor in view',
          );
        });
    },
    [],
  );

  const scheduleBoundsFetch = useCallback(
    (centerLat: number, centerLon: number, zoom: number, bounds?: {
      minLat: number;
      minLon: number;
      maxLat: number;
      maxLon: number;
    }) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        const span = Math.max(0.25, Math.min(4.0, 2.5 / Math.pow(1.4, zoom - 8)));
        const resolved = bounds ?? {
          minLat: Math.max(-89.5, centerLat - span),
          minLon: Math.max(-179.5, centerLon - span),
          maxLat: Math.min(89.5, centerLat + span),
          maxLon: Math.min(179.5, centerLon + span),
        };
        loadViewportStations({
          ...resolved,
          centerLat,
          centerLon,
        });
      }, 400);
    },
    [loadViewportStations],
  );

  const syncMapLayers = useCallback(
    (
      map: maplibregl.Map,
      items: MapStation[],
      heatmapItems: MapHeatmapPoint[],
      activeStationId: number | null,
    ) => {
      const heatmapGeoJson = buildHeatmapGeoJson(heatmapItems);
      const heatmapSource = map.getSource('air-heatmap') as
        | maplibregl.GeoJSONSource
        | undefined;
      if (heatmapSource !== undefined) {
        heatmapSource.setData(heatmapGeoJson);
      } else {
        map.addSource('air-heatmap', {
          type: 'geojson',
          data: heatmapGeoJson,
        });
        map.addLayer({
          id: 'regional-heatmap-glow',
          type: 'circle',
          source: 'air-heatmap',
          paint: {
            'circle-radius': [
              'interpolate',
              ['exponential', 2],
              ['zoom'],
              6,
              45,
              9,
              130,
              11,
              240,
              12,
              340,
            ],
            'circle-color': ['get', 'color'],
            'circle-blur': 1,
            'circle-opacity': 0.28,
          },
        });
      }

      // Sync numbered HTML station markers cleanly without external glyph dependencies
      const nextIds = new Set(items.map((s) => s.id));
      for (const [id, marker] of stationMarkersRef.current.entries()) {
        if (!nextIds.has(id)) {
          marker.remove();
          stationMarkersRef.current.delete(id);
        }
      }

      for (const st of items) {
        const band = getCpcbBandMeta(st.naqi);
        const isSelected = activeStationId === st.id;
        const textColor = isDarkBadgeText(st.naqi) ? '#0f172a' : '#ffffff';
        const existing = stationMarkersRef.current.get(st.id);

        if (existing !== undefined) {
          const btn = existing.getElement();
          btn.style.backgroundColor = band.barColor;
          btn.style.color = textColor;
          btn.style.transform = isSelected ? 'scale(1.12)' : 'scale(1)';
          btn.style.boxShadow = isSelected
            ? '0 0 0 4px rgba(255, 199, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.4)'
            : '0 2px 8px rgba(0, 0, 0, 0.35)';
          btn.textContent = String(st.naqi);
          existing.setLngLat([st.lon, st.lat]);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-label', `${st.name}: NAQI ${st.naqi}`);
          btn.textContent = String(st.naqi);
          btn.style.minWidth = '30px';
          btn.style.height = '30px';
          btn.style.padding = '0 7px';
          btn.style.borderRadius = '9999px';
          btn.style.border = '2px solid #ffffff';
          btn.style.backgroundColor = band.barColor;
          btn.style.color = textColor;
          btn.style.fontFamily = '"Plus Jakarta Sans", system-ui, sans-serif';
          btn.style.fontSize = '11px';
          btn.style.fontWeight = '800';
          btn.style.cursor = 'pointer';
          btn.style.transition = 'transform 150ms ease, box-shadow 150ms ease';
          btn.style.transform = isSelected ? 'scale(1.12)' : 'scale(1)';
          btn.style.boxShadow = isSelected
            ? '0 0 0 4px rgba(255, 199, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.4)'
            : '0 2px 8px rgba(0, 0, 0, 0.35)';
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const match = stationsRef.current.find((item) => item.id === st.id);
            setSelectedStation(match ?? st);
          });
          const marker = new maplibregl.Marker({ element: btn })
            .setLngLat([st.lon, st.lat])
            .addTo(map);
          stationMarkersRef.current.set(st.id, marker);
        }
      }
    },
    [],
  );

  // Hydrate initial viewport stations & 4x4 heatmap points immediately from backend cache
  useEffect(() => {
    loadViewportStations({
      minLat: Math.max(-89.5, conditions.location.lat - 0.25),
      minLon: Math.max(-179.5, conditions.location.lon - 0.25),
      maxLat: Math.min(89.5, conditions.location.lat + 0.25),
      maxLon: Math.min(179.5, conditions.location.lon + 0.25),
      centerLat: conditions.location.lat,
      centerLon: conditions.location.lon,
    });
  }, [conditions.location.lat, conditions.location.lon, loadViewportStations]);

  // Initialize MapLibre lazily when modal mounts (only if WebGL is supported)
  useEffect(() => {
    if (!webglSupported || mapContainerRef.current === null) {
      return;
    }

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: basemapStyle,
        center: [conditions.location.lon, conditions.location.lat],
        zoom: 10,
        minZoom: 5,
        maxZoom: 12,
        attributionControl: false,
      });
    } catch {
      setMapInitFailed(true);
      return;
    }

    mapRef.current = map;

    map.on('style.load', () => {
      if (resolvedTheme !== 'light') {
        boostDarkBasemapContrast(map);
      }
    });

    map.on('load', () => {
      if (resolvedTheme !== 'light') {
        boostDarkBasemapContrast(map);
      }
      // Distinct pulsing user location marker
      const pulseEl = document.createElement('div');
      pulseEl.style.position = 'relative';
      pulseEl.style.width = '18px';
      pulseEl.style.height = '18px';
      pulseEl.style.pointerEvents = 'none';
      const halo = document.createElement('span');
      halo.className =
        'absolute inset-0 animate-ping rounded-full bg-amber-400 opacity-55';
      const dot = document.createElement('span');
      dot.style.position = 'relative';
      dot.style.display = 'block';
      dot.style.width = '14px';
      dot.style.height = '14px';
      dot.style.margin = '2px';
      dot.style.borderRadius = '9999px';
      dot.style.border = '2.5px solid #ffffff';
      dot.style.backgroundColor = '#ffc700';
      dot.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.45)';
      pulseEl.appendChild(halo);
      pulseEl.appendChild(dot);

      userMarkerRef.current = new maplibregl.Marker({ element: pulseEl })
        .setLngLat([conditions.location.lon, conditions.location.lat])
        .addTo(map);

      syncMapLayers(
        map,
        stationsRef.current,
        heatmapRef.current,
        selectedStation?.id ?? null,
      );
    });

    map.on('moveend', () => {
      const b = map.getBounds();
      const c = map.getCenter();
      const z = map.getZoom();
      setZoomLevel(z);
      scheduleBoundsFetch(c.lat, c.lng, z, {
        minLat: Math.max(-89.5, b.getSouth()),
        minLon: Math.max(-179.5, b.getWest()),
        maxLat: Math.min(89.5, b.getNorth()),
        maxLon: Math.min(179.5, b.getEast()),
      });
    });

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (fetchAbortRef.current !== null) {
        fetchAbortRef.current.abort();
      }
      for (const marker of stationMarkersRef.current.values()) {
        marker.remove();
      }
      stationMarkersRef.current.clear();
      if (userMarkerRef.current !== null) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, [
    webglSupported,
    basemapStyle,
    resolvedTheme,
    conditions.location.lat,
    conditions.location.lon,
    scheduleBoundsFetch,
    syncMapLayers,
  ]);

  // Keep GeoJSON layers and numbered markers updated whenever data or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (map === null || !map.isStyleLoaded()) {
      return;
    }
    syncMapLayers(map, stations, heatmapPoints, selectedStation?.id ?? null);
  }, [stations, heatmapPoints, selectedStation, syncMapLayers]);

  const handleZoomDelta = (delta: number): void => {
    const nextZoom = Math.max(5, Math.min(12, zoomLevel + delta));
    setZoomLevel(nextZoom);
    if (mapRef.current !== null) {
      mapRef.current.zoomTo(nextZoom, { duration: 250 });
    } else {
      scheduleBoundsFetch(viewCenter.lat, viewCenter.lon, nextZoom);
    }
  };

  const handleRecenter = (): void => {
    onRecenterGps();
    const nextCenter = {
      lat: conditions.location.lat,
      lon: conditions.location.lon,
      label: conditions.location.name,
    };
    setViewCenter(nextCenter);
    if (mapRef.current !== null) {
      mapRef.current.flyTo({
        center: [nextCenter.lon, nextCenter.lat],
        zoom: 10,
      });
    } else {
      scheduleBoundsFetch(nextCenter.lat, nextCenter.lon, 10);
    }
  };

  const handleSearchSelect = (cand: LocationCandidate): void => {
    setSearchValue(formatCandidateLabel(cand));
    setViewCenter({ lat: cand.lat, lon: cand.lon, label: cand.name });
    if (mapRef.current !== null) {
      mapRef.current.flyTo({ center: [cand.lon, cand.lat], zoom: 10 });
    } else {
      scheduleBoundsFetch(cand.lat, cand.lon, 10);
    }
  };

  const activeName =
    selectedStation?.name ?? viewCenter.label ?? conditions.location.name;
  const activeNaqi = selectedStation?.naqi ?? conditions.naqi.index;
  const activePm25 =
    selectedStation !== null ? selectedStation.pm2_5 : conditions.pollutants.pm2_5;
  const activeBand = getCpcbBandMeta(activeNaqi);
  const markerLeftPct = Math.min(96, Math.max(4, (activeNaqi / 500) * 100));
  const useFallbackCanvas = !webglSupported || mapInitFailed;

  const fallbackProjectedHeatmap = useMemo(() => {
    const span = Math.max(0.25, 2.5 / Math.pow(1.4, zoomLevel - 8));
    return heatmapPoints.map((pt, idx) => {
      const dx = (pt.lon - viewCenter.lon) / span;
      const dy = (viewCenter.lat - pt.lat) / span;
      return {
        key: `fb-hm-${idx}`,
        xPct: Math.max(4, Math.min(96, 50 + dx * 42)),
        yPct: Math.max(6, Math.min(94, 50 + dy * 38)),
        color: getCpcbBandMeta(pt.naqi).barColor,
      };
    });
  }, [heatmapPoints, viewCenter, zoomLevel]);

  const fallbackProjectedStations = useMemo(() => {
    const span = Math.max(0.25, 2.5 / Math.pow(1.4, zoomLevel - 8));
    return stations.map((st) => {
      const dx = (st.lon - viewCenter.lon) / span;
      const dy = (viewCenter.lat - st.lat) / span;
      return {
        station: st,
        xPct: Math.max(10, Math.min(90, 50 + dx * 42)),
        yPct: Math.max(14, Math.min(82, 50 + dy * 38)),
        band: getCpcbBandMeta(st.naqi),
      };
    });
  }, [stations, viewCenter, zoomLevel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen air quality map"
      data-testid="full-map-overlay"
      className="fixed inset-0 z-50 overflow-hidden bg-surface text-ink"
    >
      {/* Map Canvas (WebGL MapLibre when supported, clean SVG/vector fallback canvas otherwise) */}
      {!useFallbackCanvas ? (
        <div ref={mapContainerRef} className="h-full w-full" />
      ) : (
        <div
          data-testid="map-fallback-canvas"
          className="relative h-full w-full overflow-hidden bg-surface"
        >
          <svg
            viewBox="0 0 1200 800"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="h-full w-full text-ink/10"
          >
            <defs>
              <pattern
                id="fullmap-grid"
                width="64"
                height="64"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 64 0 L 0 0 0 64"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="1200" height="800" fill="url(#fullmap-grid)" />
            <circle
              cx="600"
              cy="400"
              r="240"
              fill={activeBand.barColor}
              fillOpacity="0.14"
            />
            <circle
              cx="600"
              cy="400"
              r="110"
              fill={activeBand.barColor}
              fillOpacity="0.22"
            />
          </svg>

          {fallbackProjectedHeatmap.map((hm) => (
            <span
              key={hm.key}
              aria-hidden="true"
              style={{
                left: `${hm.xPct}%`,
                top: `${hm.yPct}%`,
                background: `radial-gradient(circle, ${hm.color}42 0%, transparent 70%)`,
              }}
              className="pointer-events-none absolute h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full"
            />
          ))}

          {fallbackProjectedStations.map(({ station, xPct, yPct, band }) => {
            const isSelected = selectedStation?.id === station.id;
            return (
              <button
                key={station.id}
                type="button"
                onClick={() => setSelectedStation(station)}
                style={{
                  left: `${xPct}%`,
                  top: `${yPct}%`,
                  backgroundColor: band.barColor,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card px-2.5 py-1 font-display text-xs font-extrabold text-slate-950 shadow-md transition ${
                  isSelected ? 'scale-110 ring-4 ring-accent/50' : ''
                }`}
              >
                {station.naqi}
              </button>
            );
          })}

          <span
            style={{ left: '50%', top: '50%' }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          >
            <span className="flex h-4 w-4 rounded-full border-2 border-card bg-accent shadow" />
          </span>
        </div>
      )}

      {/* Degraded / Empty Ground Sensor Pill */}
      {degradedNotice !== null && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-20 -translate-x-1/2 lg:top-5">
          <div className="rounded-full border border-line bg-card/95 px-4 py-1.5 text-xs font-semibold text-ink shadow-md backdrop-blur-md">
            {degradedNotice}
          </div>
        </div>
      )}

      {/* DESKTOP OVERLAY CONTROLS */}
      <div className="pointer-events-none hidden lg:block">
        {/* Top-left Exit Map + Search */}
        <div className="pointer-events-auto fixed left-5 top-5 z-20 flex w-[340px] flex-col gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="exit-map-btn"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-card/95 px-3.5 py-2 text-xs font-semibold text-ink shadow-md backdrop-blur-md transition hover:border-accent/50"
            >
              <X className="h-3.5 w-3.5" />
              <span>Exit Map</span>
            </button>

            <div className="flex-1 rounded-xl border border-line bg-card/95 px-3 py-1.5 shadow-md backdrop-blur-md">
              <LocationAutocomplete
                id="map-city-search"
                placeholder="Jump to any city..."
                value={searchValue}
                onValueChange={setSearchValue}
                onSelect={handleSearchSelect}
                inputClassName="w-full bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </div>
          </div>

          {/* Left 340px Floating Station / Area Inspector Card */}
          <section
            aria-label="Selected station inspector"
            className="w-[340px] space-y-3.5 rounded-3xl border border-line bg-card/95 p-5 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  {selectedStation !== null
                    ? 'GROUND SENSOR'
                    : 'AREA ESTIMATE'}
                </p>
                <h2 className="mt-0.5 truncate font-display text-lg font-bold text-ink">
                  {activeName}
                </h2>
                {selectedStation !== null && (
                  <p className="text-xs text-ink-muted">
                    {selectedStation.distance_km} km from {viewCenter.label}
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${activeBand.badgeClass}`}
              >
                {activeBand.label}
              </span>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="tabular-nums font-display text-4xl font-extrabold text-ink">
                {activeNaqi}
              </span>
              <span className="text-xs font-semibold text-ink-muted">
                CPCB NAQI
              </span>
            </div>

            {/* Mini Spectrum Bar */}
            <div className="relative h-2 w-full rounded-full bg-elevated">
              <div
                className="h-full w-full rounded-full opacity-85"
                style={{
                  background:
                    'linear-gradient(90deg,#10b981 0%,#84cc16 20%,#f59e0b 40%,#f97316 60%,#f43f5e 80%,#dc2626 100%)',
                }}
              />
              <span
                style={{ left: `${markerLeftPct}%` }}
                className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-ink shadow"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-elevated/60 p-2.5 text-center text-xs">
              <div>
                <p className="text-[10px] text-ink-muted">PM2.5</p>
                <p className="tabular-nums font-bold text-ink">
                  {activePm25 !== null ? `${activePm25}` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-ink-muted">Wind</p>
                <p className="tabular-nums font-bold text-ink">
                  {Math.round(conditions.weather.wind_kph)} km/h
                </p>
              </div>
              <div>
                <p className="text-[10px] text-ink-muted">Temp</p>
                <p className="tabular-nums font-bold text-ink">
                  {formatTemp(conditions.weather.temp_c)}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-ink-muted">
              {getAdvisoryLine(activeNaqi)}
            </p>

            {stations.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {stations.slice(0, 4).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStation(st)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      selectedStation?.id === st.id
                        ? 'border-accent bg-accent/15 text-accent-text'
                        : 'border-line bg-elevated text-ink-muted hover:text-ink'
                    }`}
                  >
                    {st.name}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              data-testid="map-ask-assistant-btn"
              onClick={() => onAskAssistantAboutArea(activeName, activeNaqi)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink transition hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ask Assistant About This Area</span>
            </button>
          </section>
        </div>

        {/* Bottom-left CPCB NAQI Legend */}
        <div className="pointer-events-auto fixed bottom-5 left-5 z-20 flex items-center gap-3 rounded-2xl border border-line bg-card/95 px-4 py-2.5 text-[11px] shadow-md backdrop-blur-md">
          <span className="font-bold text-ink-muted">CPCB NAQI</span>
          {CPCB_LEGEND.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span
                style={{ backgroundColor: item.color }}
                className="h-2.5 w-2.5 rounded-full"
              />
              <span className="font-medium text-ink">{item.label}</span>
            </span>
          ))}
        </div>

        {/* Bottom-right Zoom & GPS Recenter Controls */}
        <div className="pointer-events-auto fixed bottom-5 right-5 z-20 flex flex-col gap-2">
          <button
            type="button"
            aria-label="Zoom in map"
            onClick={() => handleZoomDelta(1)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/95 text-ink shadow-md backdrop-blur-md hover:border-accent/50"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom out map"
            onClick={() => handleZoomDelta(-1)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/95 text-ink shadow-md backdrop-blur-md hover:border-accent/50"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Recenter map to GPS"
            onClick={handleRecenter}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-card/95 text-accent-text shadow-md backdrop-blur-md hover:border-accent/50"
          >
            <Crosshair className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* MOBILE OVERLAY CONTROLS */}
      <div className="pointer-events-none lg:hidden">
        {/* Top Floating Bar */}
        <div className="pointer-events-auto fixed inset-x-3 top-3 z-20 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="Close map"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-card/95 text-ink shadow-md backdrop-blur-md"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-line bg-card/95 px-3.5 py-2 text-xs font-semibold text-ink shadow-md backdrop-blur-md">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-text" />
            <span className="truncate">{viewCenter.label}</span>
          </div>

          <button
            type="button"
            aria-label="Recenter GPS"
            onClick={handleRecenter}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-card/95 text-accent-text shadow-md backdrop-blur-md"
          >
            <Crosshair className="h-4 w-4" />
          </button>
        </div>

        {/* Right-side Compact Legend + Zoom Stack */}
        <div className="pointer-events-auto fixed right-3 top-20 z-20 flex flex-col items-end gap-2">
          <div className="flex flex-col gap-1 rounded-2xl border border-line bg-card/95 p-2 shadow-md backdrop-blur-md">
            {CPCB_LEGEND.map((item) => (
              <span
                key={item.label}
                title={item.label}
                style={{ backgroundColor: item.color }}
                className="h-2.5 w-2.5 rounded-full"
              />
            ))}
          </div>
          <button
            type="button"
            aria-label="Mobile zoom in"
            onClick={() => handleZoomDelta(1)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card/95 text-ink shadow-md"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Mobile zoom out"
            onClick={() => handleZoomDelta(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card/95 text-ink shadow-md"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        {/* Bottom Floating Station Detail Sheet */}
        <div className="pointer-events-auto fixed inset-x-3 bottom-3 z-20 rounded-3xl border border-line bg-card/95 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-ink">
                {activeName}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                <span className="tabular-nums font-bold text-ink">
                  NAQI {activeNaqi}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Wind className="h-3 w-3" />
                  {Math.round(conditions.weather.wind_kph)} km/h
                </span>
                <span className="inline-flex items-center gap-1">
                  <Thermometer className="h-3 w-3" />
                  {formatTemp(conditions.weather.temp_c)}
                </span>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${activeBand.badgeClass}`}
            >
              {activeBand.label}
            </span>
          </div>

          <button
            type="button"
            data-testid="mobile-map-ask-assistant-btn"
            onClick={() => onAskAssistantAboutArea(activeName, activeNaqi)}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Ask Assistant About This Area</span>
          </button>
        </div>
      </div>
    </div>
  );
}
