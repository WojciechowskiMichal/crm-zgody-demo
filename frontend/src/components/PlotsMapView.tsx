import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Focus,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Phone,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Satellite,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { Plot, PlotStatus, Project } from '../types/crm';
import {
  ALL_PLOT_STATUSES,
  getPlotConsentStats,
  getPlotSlaAlerts,
  getPlotTripsCount,
  sanitizePhoneForTel,
  SlaThresholds,
} from '../utils/crmHelpers';
import {
  doesRouteIntersectPlot,
  getAvailablePropertyKeys,
  getCategoryColorHex,
  getFeatureCategoryValue,
  getLayerCategories,
  loadProjectRouteLayers,
  MAX_ROUTE_FILE_SIZE_BYTES,
  parseRouteFileToLayers,
  ROUTE_COLOR_PALETTE,
  RouteLayerColor,
  RouteLayerStyle,
  saveProjectRouteLayers,
  UploadedRouteLayer,
} from '../utils/routeLayers';
import { fetchUldkParcel, UldkParcelResult } from '../utils/uldk';

interface PlotsMapViewProps {
  activeProject: Project;
  projectPlots: Plot[];
  canCreatePlot: boolean;
  slaThresholds?: SlaThresholds;
  onOpenPlot: (plotId: string) => void;
  onAddPlotFromUldk: (parcel: UldkParcelResult) => void;
}

const STATUS_COLOR_MAP: Record<PlotStatus, { stroke: string; fill: string }> = {
  Zgoda: { stroke: '#047857', fill: '#10b981' },
  'Zgoda Ustna': { stroke: '#0f766e', fill: '#14b8a6' },
  'Zgoda warunkowa': { stroke: '#4d7c0f', fill: '#84cc16' },
  'Ośw. C': { stroke: '#0369a1', fill: '#0ea5e9' },
  'W biurze': { stroke: '#4338ca', fill: '#6366f1' },
  'W terenie': { stroke: '#c2410c', fill: '#f97316' },
  Poczta: { stroke: '#1d4ed8', fill: '#3b82f6' },
  'Po stronie Projektanta': { stroke: '#6d28d9', fill: '#8b5cf6' },
  Odmowa: { stroke: '#b91c1c', fill: '#ef4444' },
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const PlotsMapView: React.FC<PlotsMapViewProps> = ({
  activeProject,
  projectPlots,
  canCreatePlot,
  slaThresholds,
  onOpenPlot,
  onAddPlotFromUldk,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const osmLayerRef = useRef<L.TileLayer | null>(null);
  const ortoLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const kiegLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const plotsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const searchLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayersGroupRef = useRef<L.LayerGroup | null>(null);
  const routeGeoJsonRefs = useRef<Record<string, L.GeoJSON>>({});
  const routeFileInputRef = useRef<HTMLInputElement>(null);

  // Cache ULDK results by TERYT across renders
  const uldkCacheRef = useRef<Map<string, UldkParcelResult | null>>(new Map());

  const [baseLayer, setBaseLayer] = useState<'osm' | 'orto'>('osm');
  const [showKiegOverlay, setShowKiegOverlay] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Project parcels loading state
  const [loadingProjectGeoms, setLoadingProjectGeoms] = useState(false);
  const [loadedCount, setLoadedCount] = useState(0);
  const [missingTeryts, setMissingTeryts] = useState<string[]>([]);
  const [uldkNetworkError, setUldkNetworkError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Live ULDK search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<UldkParcelResult | null>(
    null
  );

  // Boczny podgląd działki (hover + przypięcie kliknięciem)
  const [hoveredPlotId, setHoveredPlotId] = useState<string | null>(null);
  const [pinnedPlotId, setPinnedPlotId] = useState<string | null>(null);

  // Wgrane warstwy trasy światłowodowej (GeoJSON / KML)
  const [routeLayers, setRouteLayers] = useState<UploadedRouteLayer[]>(() =>
    loadProjectRouteLayers(activeProject.id)
  );
  const [routeUploadError, setRouteUploadError] = useState<string | null>(null);
  const [routeUploadNotice, setRouteUploadNotice] = useState<string | null>(
    null
  );
  const [expandedLayers, setExpandedLayers] = useState<Record<string, boolean>>(
    {}
  );

  // Interaktywna legenda statusów działek
  const [visibleStatuses, setVisibleStatuses] = useState<
    Record<PlotStatus, boolean>
  >(() =>
    ALL_PLOT_STATUSES.reduce((acc, st) => {
      acc[st] = true;
      return acc;
    }, {} as Record<PlotStatus, boolean>)
  );

  // Wykrywanie kolizji trasy z działkami
  const [collisionPlotIds, setCollisionPlotIds] = useState<string[] | null>(
    null
  );
  const plotBoundsRef = useRef<Record<string, L.LatLngBounds>>({});
  const didFitInitialBoundsRef = useRef<string | null>(null);

  const previewPlot = useMemo(() => {
    const id = pinnedPlotId || hoveredPlotId;
    if (!id) return null;
    return projectPlots.find((p) => p.id === id) || null;
  }, [pinnedPlotId, hoveredPlotId, projectPlots]);

  useEffect(() => {
    setHoveredPlotId(null);
    setPinnedPlotId(null);
    setRouteLayers(loadProjectRouteLayers(activeProject.id));
    setRouteUploadError(null);
    setRouteUploadNotice(null);
    setCollisionPlotIds(null);
    didFitInitialBoundsRef.current = null;
  }, [activeProject.id]);

  useEffect(() => {
    saveProjectRouteLayers(activeProject.id, routeLayers);
  }, [activeProject.id, routeLayers]);

  const plotsWithTeryt = useMemo(
    () => projectPlots.filter((p) => p.teryt && p.teryt.trim().length > 0),
    [projectPlots]
  );

  const alreadyInProject = useMemo(() => {
    if (!searchResult) return false;
    const target = searchResult.teryt.trim().toLowerCase();
    return projectPlots.some((p) => p.teryt.trim().toLowerCase() === target);
  }, [searchResult, projectPlots]);

  // Keep latest onOpenPlot in ref for Leaflet popup click handler
  const onOpenPlotRef = useRef(onOpenPlot);
  onOpenPlotRef.current = onOpenPlot;

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [52.069, 19.48],
      zoom: 6,
      maxZoom: 19,
      zoomControl: true,
    });

    const osm = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxNativeZoom: 19,
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }
    );

    const orto = L.tileLayer.wms(
      'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution',
      {
        layers: 'Raster',
        format: 'image/jpeg',
        transparent: false,
        version: '1.1.1',
        maxZoom: 19,
        attribution: '&copy; GUGiK Geoportal 2 (Ortofotomapa)',
      }
    );

    const kieg = L.tileLayer.wms(
      'https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow',
      {
        layers: 'dzialki,numery_dzialek',
        format: 'image/png',
        transparent: true,
        version: '1.1.1',
        maxZoom: 19,
        attribution: '&copy; GUGiK KIEG',
      }
    );

    osm.addTo(map);
    kieg.addTo(map);

    const plotsGroup = L.layerGroup().addTo(map);
    const searchGroup = L.layerGroup().addTo(map);
    const routeGroup = L.layerGroup().addTo(map);

    map.on('popupopen', (e) => {
      const popupEl = e.popup.getElement();
      if (!popupEl) return;
      const btn = popupEl.querySelector<HTMLButtonElement>('[data-open-plot-id]');
      if (btn) {
        btn.onclick = () => {
          const id = btn.getAttribute('data-open-plot-id');
          if (id) onOpenPlotRef.current(id);
        };
      }
    });

    mapRef.current = map;
    osmLayerRef.current = osm;
    ortoLayerRef.current = orto;
    kiegLayerRef.current = kieg;
    plotsLayerGroupRef.current = plotsGroup;
    searchLayerGroupRef.current = searchGroup;
    routeLayersGroupRef.current = routeGroup;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      osmLayerRef.current = null;
      ortoLayerRef.current = null;
      kiegLayerRef.current = null;
      plotsLayerGroupRef.current = null;
      searchLayerGroupRef.current = null;
      routeLayersGroupRef.current = null;
    };
  }, []);

  // Recalculate Leaflet map size, lock body scroll & handle Esc in fullscreen mode
  useEffect(() => {
    const timer1 = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
    }, 60);
    const timer2 = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
    }, 250);

    if (!isFullscreen) {
      return () => {
        window.clearTimeout(timer1);
        window.clearTimeout(timer2);
      };
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  // Switch base layer (OSM vs Geoportal Orto)
  useEffect(() => {
    const map = mapRef.current;
    const osm = osmLayerRef.current;
    const orto = ortoLayerRef.current;
    if (!map || !osm || !orto) return;

    if (baseLayer === 'osm') {
      if (map.hasLayer(orto)) map.removeLayer(orto);
      if (!map.hasLayer(osm)) osm.addTo(map);
    } else {
      if (map.hasLayer(osm)) map.removeLayer(osm);
      if (!map.hasLayer(orto)) orto.addTo(map);
    }
  }, [baseLayer]);

  // Toggle KIEG overlay
  useEffect(() => {
    const map = mapRef.current;
    const kieg = kiegLayerRef.current;
    if (!map || !kieg) return;

    if (showKiegOverlay) {
      if (!map.hasLayer(kieg)) kieg.addTo(map);
    } else {
      if (map.hasLayer(kieg)) map.removeLayer(kieg);
    }
  }, [showKiegOverlay]);

  // Fetch & render project parcels from ULDK
  useEffect(() => {
    const map = mapRef.current;
    const group = plotsLayerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    setLoadedCount(0);
    setMissingTeryts([]);
    setUldkNetworkError(null);

    if (plotsWithTeryt.length === 0) {
      setLoadingProjectGeoms(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const loadAll = async () => {
      setLoadingProjectGeoms(true);
      const bounds = L.latLngBounds([]);
      let loaded = 0;
      const missing: string[] = [];
      let networkFailed = false;

      await Promise.all(
        plotsWithTeryt.map(async (plot) => {
          const terytKey = plot.teryt.trim();
          let result = uldkCacheRef.current.get(terytKey);

          if (result === undefined) {
            try {
              result = await fetchUldkParcel(terytKey, controller.signal);
              uldkCacheRef.current.set(terytKey, result);
            } catch (err) {
              if ((err as Error)?.name === 'AbortError') return;
              networkFailed = true;
              result = null;
            }
          }

          if (cancelled) return;

          if (!result || result.polygons.length === 0) {
            missing.push(terytKey);
            return;
          }

          loaded++;
          if (!visibleStatuses[plot.status]) {
            return;
          }

          const isCollision = collisionPlotIds?.includes(plot.id) ?? false;
          const colors = STATUS_COLOR_MAP[plot.status] ?? {
            stroke: '#475569',
            fill: '#64748b',
          };

          const ownersHtml =
            plot.owners.length > 0
              ? plot.owners
                  .slice(0, 3)
                  .map((o) => escapeHtml(o.name))
                  .join(', ') +
                (plot.owners.length > 3 ? ` (+${plot.owners.length - 3})` : '')
              : 'Brak przypisanych właścicieli';

          const popupHtml = `
            <div style="min-width: 210px; font-family: system-ui, sans-serif;">
              <div style="font-weight: 800; font-size: 14px; color: #0f172a; margin-bottom: 2px;">
                Działka nr ${escapeHtml(plot.number)}
              </div>
              <div style="font-size: 11px; color: #64748b; font-family: monospace; margin-bottom: 6px;">
                ${escapeHtml(plot.teryt)}
              </div>
              <div style="display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: ${colors.fill}22; color: ${colors.stroke}; border: 1px solid ${colors.fill}55; margin-bottom: 8px;">
                ${escapeHtml(plot.status)}
              </div>
              <div style="font-size: 12px; color: #334155; margin-bottom: 10px;">
                <strong>Właściciele:</strong> ${ownersHtml}
              </div>
              <button
                type="button"
                data-open-plot-id="${escapeHtml(plot.id)}"
                style="width: 100%; padding: 6px 10px; border-radius: 8px; border: none; background: #4f46e5; color: #ffffff; font-size: 12px; font-weight: 700; cursor: pointer;"
              >
                Otwórz kartę działki
              </button>
            </div>
          `;

          for (const polyRings of result.polygons) {
            const poly = L.polygon(polyRings, {
              color: isCollision ? '#facc15' : colors.stroke,
              weight: isCollision ? 4 : 2.5,
              fillColor: colors.fill,
              fillOpacity: isCollision ? 0.55 : 0.35,
            }).bindPopup(popupHtml);

            poly.on('mouseover', () => {
              setHoveredPlotId(plot.id);
              poly.setStyle({ weight: 4.5, fillOpacity: 0.6 });
            });
            poly.on('mouseout', () => {
              setHoveredPlotId((prev) => (prev === plot.id ? null : prev));
              poly.setStyle({
                weight: isCollision ? 4 : 2.5,
                fillOpacity: isCollision ? 0.55 : 0.35,
              });
            });
            poly.on('click', () => {
              setPinnedPlotId(plot.id);
            });

            poly.addTo(group);
            const pb = poly.getBounds();
            plotBoundsRef.current[plot.id] = pb;
            bounds.extend(pb);
          }
        })
      );

      if (cancelled) return;
      setLoadedCount(loaded);
      setMissingTeryts(missing);
      if (networkFailed) {
        setUldkNetworkError(
          'Brak połączenia z usługą ULDK (Geoportal 2) lub przekroczono limit czasu. Podkład mapy pozostaje dostępny.'
        );
      }
      if (
        bounds.isValid() &&
        didFitInitialBoundsRef.current !== `${activeProject.id}-${reloadNonce}`
      ) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
        didFitInitialBoundsRef.current = `${activeProject.id}-${reloadNonce}`;
      }
      setLoadingProjectGeoms(false);
    };

    loadAll();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    plotsWithTeryt,
    reloadNonce,
    visibleStatuses,
    collisionPlotIds,
    activeProject.id,
  ]);

  // Renderowanie wgranych warstw trasy światłowodowej (GeoJSON / KML)
  useEffect(() => {
    const group = routeLayersGroupRef.current;
    if (!group) return;

    group.clearLayers();
    routeGeoJsonRefs.current = {};

    for (const layer of routeLayers) {
      if (!layer.visible) continue;
      const fallbackHex = ROUTE_COLOR_PALETTE[layer.color]?.hex || '#06b6d4';
      const hiddenCats = new Set(layer.hiddenCategories || []);

      const filteredFeatures = layer.geojson.features.filter((feature) => {
        if (!layer.categoryField) return true;
        const catVal = getFeatureCategoryValue(feature, layer.categoryField);
        return !hiddenCats.has(catVal);
      });

      const geoLayer = L.geoJSON(
        { type: 'FeatureCollection', features: filteredFeatures } as any,
        {
          style: (feature) => {
            const catVal = getFeatureCategoryValue(
              feature as any,
              layer.categoryField
            );
            const featureHex = layer.categoryField
              ? getCategoryColorHex(catVal, fallbackHex)
              : fallbackHex;
            return {
              color: featureHex,
              weight: layer.weight,
              opacity: 0.92,
              dashArray: layer.style === 'dashed' ? '8, 6' : undefined,
              fillColor: featureHex,
              fillOpacity: 0.2,
            };
          },
          pointToLayer: (feature, latlng) => {
            const catVal = getFeatureCategoryValue(
              feature as any,
              layer.categoryField
            );
            const featureHex = layer.categoryField
              ? getCategoryColorHex(catVal, fallbackHex)
              : fallbackHex;
            return L.circleMarker(latlng, {
              radius: Math.max(5, layer.weight + 2),
              color: '#ffffff',
              weight: 1.5,
              fillColor: featureHex,
              fillOpacity: 0.95,
            });
          },
          onEachFeature: (feature, featureLayer) => {
            const catVal = getFeatureCategoryValue(
              feature as any,
              layer.categoryField
            );
            const featureHex = layer.categoryField
              ? getCategoryColorHex(catVal, fallbackHex)
              : fallbackHex;
            const props = (feature?.properties || {}) as Record<string, unknown>;
            const entries = Object.entries(props).filter(
              ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
            );
            const rowsHtml =
              entries.length > 0
                ? entries
                    .map(
                      ([k, v]) =>
                        `<tr><td style="padding:2px 8px 2px 0;color:#64748b;font-weight:600;vertical-align:top;">${escapeHtml(
                          k
                        )}</td><td style="padding:2px 0;color:#0f172a;word-break:break-word;">${escapeHtml(
                          String(v)
                        )}</td></tr>`
                    )
                    .join('')
                : '<tr><td style="color:#64748b;">Brak dodatkowych atrybutów</td></tr>';

            featureLayer.bindPopup(
              `<div style="min-width:200px;max-width:280px;font-family:system-ui,sans-serif;font-size:12px;">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;">
                  <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${featureHex};"></span>
                  <strong style="font-size:13px;color:#0f172a;">${escapeHtml(
                    layer.name
                  )}${
                    layer.categoryField
                      ? ` • ${escapeHtml(catVal)}`
                      : ''
                  }</strong>
                </div>
                <table style="width:100%;border-collapse:collapse;font-size:11px;">
                  ${rowsHtml}
                </table>
              </div>`
            );
          },
        }
      );

      geoLayer.addTo(group);
      routeGeoJsonRefs.current[layer.id] = geoLayer;
    }
  }, [routeLayers]);

  const handleUploadRouteFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setRouteUploadError(null);
    setRouteUploadNotice(null);

    const added: UploadedRouteLayer[] = [];
    try {
      for (const file of Array.from(fileList)) {
        if (file.size > MAX_ROUTE_FILE_SIZE_BYTES) {
          throw new Error(
            `Plik "${file.name}" przekracza maksymalny rozmiar 15 MB.`
          );
        }
        const text = await file.text();
        const parsed = parseRouteFileToLayers(
          file.name,
          text,
          routeLayers.length + added.length
        );
        added.push(...parsed);
      }

      if (added.length > 0) {
        setRouteLayers((prev) => [...prev, ...added]);
        setRouteUploadNotice(
          `Wgrano ${added.length} ${
            added.length === 1 ? 'warstwę' : 'warstwy/warstw'
          } trasy światłowodowej.`
        );
        setTimeout(() => setRouteUploadNotice(null), 4000);

        // Przybliżenie mapy do nowo wgranych warstw
        const map = mapRef.current;
        if (map) {
          const combinedBounds = L.latLngBounds([]);
          for (const l of added) {
            const temp = L.geoJSON(l.geojson as any);
            const b = temp.getBounds();
            if (b.isValid()) combinedBounds.extend(b);
          }
          if (combinedBounds.isValid()) {
            map.fitBounds(combinedBounds, { padding: [40, 40], maxZoom: 18 });
          }
        }
      }
    } catch (err) {
      setRouteUploadError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wczytać pliku z trasą.'
      );
    } finally {
      if (routeFileInputRef.current) {
        routeFileInputRef.current.value = '';
      }
    }
  };

  const handleZoomToRouteLayer = (layer: UploadedRouteLayer) => {
    const map = mapRef.current;
    if (!map) return;
    const existing = routeGeoJsonRefs.current[layer.id];
    const bounds = existing
      ? existing.getBounds()
      : L.geoJSON(layer.geojson as any).getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
    }
  };

  const handleUpdateRouteLayer = (
    layerId: string,
    patch: Partial<UploadedRouteLayer>
  ) => {
    setRouteLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, ...patch } : l))
    );
  };

  const handleRemoveRouteLayer = (layerId: string) => {
    setRouteLayers((prev) => prev.filter((l) => l.id !== layerId));
  };

  const handleToggleLayerCategory = (layerId: string, categoryValue: string) => {
    setRouteLayers((prev) =>
      prev.map((l) => {
        if (l.id !== layerId) return l;
        const hidden = new Set(l.hiddenCategories || []);
        if (hidden.has(categoryValue)) hidden.delete(categoryValue);
        else hidden.add(categoryValue);
        return { ...l, hiddenCategories: Array.from(hidden) };
      })
    );
  };

  const handleDetectCollisions = () => {
    const visibleLayers = routeLayers.filter((l) => l.visible);
    if (visibleLayers.length === 0) {
      setCollisionPlotIds([]);
      return;
    }
    const collidingIds: string[] = [];
    for (const plot of plotsWithTeryt) {
      const geom = uldkCacheRef.current.get(plot.teryt.trim());
      if (!geom || geom.polygons.length === 0) continue;
      if (doesRouteIntersectPlot(geom.polygons, visibleLayers)) {
        collidingIds.push(plot.id);
      }
    }
    setCollisionPlotIds(collidingIds);
  };

  const handleFocusPlot = (plotId: string) => {
    setPinnedPlotId(plotId);
    const bounds = plotBoundsRef.current[plotId];
    if (bounds && bounds.isValid()) {
      mapRef.current?.fitBounds(bounds, { padding: [60, 60], maxZoom: 18 });
    }
  };

  const handleSearchParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    setSearching(true);
    setSearchError(null);
    setSearchResult(null);
    searchLayerGroupRef.current?.clearLayers();

    try {
      const res = await fetchUldkParcel(q);
      if (!res) {
        setSearchError(
          `Nie znaleziono działki dla zapytania „${q}” w usłudze Geoportal 2 (ULDK).`
        );
        return;
      }

      setSearchResult(res);
      const group = searchLayerGroupRef.current;
      const map = mapRef.current;
      if (group && map) {
        const bounds = L.latLngBounds([]);
        for (const polyRings of res.polygons) {
          const poly = L.polygon(polyRings, {
            color: '#0891b2',
            weight: 3,
            dashArray: '6, 4',
            fillColor: '#06b6d4',
            fillOpacity: 0.28,
          }).addTo(group);
          bounds.extend(poly.getBounds());
        }
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [60, 60], maxZoom: 18 });
        }
      }
    } catch {
      setSearchError(
        'Nie udało się połączyć z usługą ULDK (Geoportal 2). Sprawdź połączenie z internetem.'
      );
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Nagłówek i wyszukiwarka Geoportal 2 */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-soft space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MapIcon className="w-5 h-5 text-indigo-600" />
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 font-display">
                Mapa działek — {activeProject.name}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Integracja na żywo z Geoportal 2 (ULDK + WMS KIEG + Ortofotomapa)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Przełącznik podkładu */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => setBaseLayer('osm')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  baseLayer === 'osm'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                OpenStreetMap
              </button>
              <button
                type="button"
                onClick={() => setBaseLayer('orto')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  baseLayer === 'orto'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Satellite className="w-3.5 h-3.5" />
                Ortofotomapa G2
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowKiegOverlay((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition ${
                showKiegOverlay
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Granice działek (KIEG)
            </button>

            <button
              type="button"
              onClick={() => mapRef.current?.setView([52.069, 19.48], 6)}
              className="px-3 py-2 rounded-xl text-xs font-semibold border bg-white text-slate-700 border-slate-200 hover:bg-slate-50 flex items-center gap-1.5 transition"
              title="Resetuj widok na całą Polskę"
            >
              <Focus className="w-3.5 h-3.5 text-indigo-600" />
              Cała Polska
            </button>

            <button
              type="button"
              onClick={() => {
                uldkCacheRef.current.clear();
                setReloadNonce((n) => n + 1);
              }}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
              title="Odśwież geometrię z ULDK"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingProjectGeoms ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Wyszukiwarka działki ULDK */}
        <form
          onSubmit={handleSearchParcel}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Wpisz TERYT (np. 022602_1.0003.59) lub nazwę i numer (np. Bielanka 120/1)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition shrink-0"
          >
            {searching ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            Szukaj w Geoportal 2
          </button>
        </form>

        {/* Szybkie przykłady */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span>Przykłady:</span>
          {['022602_1.0003.59', '021204_5.0001.120/1', 'Bielanka 120/1'].map(
            (ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setSearchQuery(ex)}
                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono transition"
              >
                {ex}
              </button>
            )
          )}
        </div>

        {/* Wynik wyszukiwania ULDK */}
        {searchError && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {searchResult && (
          <div className="p-3.5 rounded-xl bg-cyan-50/80 border border-cyan-200 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cyan-700" />
                <span className="text-sm font-bold text-slate-900">
                  Działka nr {searchResult.parcel || '—'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white border border-cyan-200 text-[11px] font-mono text-cyan-900">
                  {searchResult.teryt}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                Obręb: <strong>{searchResult.region || '—'}</strong> • Gmina:{' '}
                <strong>{searchResult.commune || '—'}</strong>
              </p>
            </div>

            {canCreatePlot && (
              <button
                type="button"
                disabled={alreadyInProject}
                onClick={() => onAddPlotFromUldk(searchResult)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                  alreadyInProject
                    ? 'bg-slate-200 text-slate-600 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                }`}
              >
                <Plus className="w-4 h-4" />
                {alreadyInProject
                  ? 'Działka jest już w projekcie'
                  : '+ Dodaj działkę do projektu'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Status ULDK + ostrzeżenia */}
      {(uldkNetworkError || missingTeryts.length > 0) && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            {uldkNetworkError && <p className="font-semibold">{uldkNetworkError}</p>}
            {missingTeryts.length > 0 && (
              <p>
                Nie znaleziono geometrii ULDK dla {missingTeryts.length} TERYT:{' '}
                <span className="font-mono">{missingTeryts.join(', ')}</span>.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Panel trasy światłowodowej i warstw (GeoJSON / KML) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-soft space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Cable className="w-4 h-4 text-cyan-600" />
              Trasa światłowodowa i warstwy projektowe (GeoJSON / KML)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Z QGIS/ZWCAD wyeksportuj jako <strong>GeoJSON (EPSG:4326)</strong> lub <strong>KML</strong>. Obiekty z atrybutem warstwy zostaną automatycznie podzielone.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={routeFileInputRef}
              type="file"
              multiple
              accept=".geojson,.json,.kml"
              onChange={(e) => handleUploadRouteFiles(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => routeFileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Upload className="w-3.5 h-3.5" />
              + Wgraj trasę / warstwy (GeoJSON, KML)
            </button>
            {routeLayers.some((l) => l.visible) && (
              <button
                type="button"
                onClick={handleDetectCollisions}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Wykryj kolizje z trasą
              </button>
            )}
          </div>
        </div>

        {routeUploadError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{routeUploadError}</span>
          </div>
        )}

        {routeUploadNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{routeUploadNotice}</span>
          </div>
        )}

        {routeLayers.length > 0 && (
          <div className="space-y-2 pt-1">
            {routeLayers.map((layer) => {
              const propKeys = getAvailablePropertyKeys(layer.geojson.features);
              const categories = getLayerCategories(layer);
              const isExpanded =
                expandedLayers[layer.id] ?? categories.length >= 2;

              return (
                <div
                  key={layer.id}
                  className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-[180px]">
                      {categories.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLayers((prev) => ({
                              ...prev,
                              [layer.id]: !isExpanded,
                            }))
                          }
                          className="p-0.5 rounded hover:bg-slate-200 text-slate-500"
                          title="Rozwiń/zwiń podkategorie"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={layer.visible}
                          onChange={(e) =>
                            handleUpdateRouteLayer(layer.id, {
                              visible: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        <span
                          className={`w-3 h-3 rounded-full shrink-0 ${
                            ROUTE_COLOR_PALETTE[layer.color]?.badgeClass ||
                            'bg-cyan-500'
                          }`}
                        />
                        <span className="text-xs font-bold text-slate-900">
                          {layer.name}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          ({layer.geojson.features.length} ob.)
                        </span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Wybór pola kategorii z QGIS */}
                      {propKeys.length > 0 && (
                        <select
                          value={layer.categoryField || ''}
                          onChange={(e) =>
                            handleUpdateRouteLayer(layer.id, {
                              categoryField: e.target.value || undefined,
                              hiddenCategories: [],
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 max-w-[160px]"
                          title="Koloruj według atrybutu"
                        >
                          <option value="">Jednolity kolor</option>
                          {propKeys.map((k) => (
                            <option key={k} value={k}>
                              Kolor wg: {k}
                            </option>
                          ))}
                        </select>
                      )}

                      {/* Próbniki kolorów (gdy jednolity kolor lub fallback) */}
                      <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                        {(
                          Object.keys(ROUTE_COLOR_PALETTE) as RouteLayerColor[]
                        ).map((cKey) => (
                          <button
                            key={cKey}
                            type="button"
                            onClick={() =>
                              handleUpdateRouteLayer(layer.id, { color: cKey })
                            }
                            title={ROUTE_COLOR_PALETTE[cKey].label}
                            className={`w-4 h-4 rounded-full transition ${
                              ROUTE_COLOR_PALETTE[cKey].badgeClass
                            } ${
                              layer.color === cKey
                                ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                                : 'opacity-70 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>

                      {/* Grubość linii */}
                      <select
                        value={layer.weight}
                        onChange={(e) =>
                          handleUpdateRouteLayer(layer.id, {
                            weight: Number(e.target.value),
                          })
                        }
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700"
                        title="Grubość linii"
                      >
                        <option value={2}>Cienka (2px)</option>
                        <option value={4}>Średnia (4px)</option>
                        <option value={6}>Gruba (6px)</option>
                      </select>

                      {/* Styl linii */}
                      <select
                        value={layer.style}
                        onChange={(e) =>
                          handleUpdateRouteLayer(layer.id, {
                            style: e.target.value as RouteLayerStyle,
                          })
                        }
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700"
                        title="Styl linii"
                      >
                        <option value="solid">Ciągła</option>
                        <option value="dashed">Przerywana</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleZoomToRouteLayer(layer)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                        title="Przybliż do warstwy"
                      >
                        <Focus className="w-3.5 h-3.5" />
                        Przybliż
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveRouteLayer(layer.id)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        title="Usuń warstwę"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Drzewko podkategorii QGIS */}
                  {isExpanded && categories.length > 0 && (
                    <div className="pl-6 pt-1.5 border-t border-slate-200/80 flex flex-wrap gap-2">
                      {categories.map((cat) => (
                        <label
                          key={cat.value}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer transition ${
                            cat.visible
                              ? 'bg-white border-slate-200 text-slate-800 font-semibold'
                              : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={cat.visible}
                            onChange={() =>
                              handleToggleLayerCategory(layer.id, cat.value)
                            }
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.colorHex }}
                          />
                          <span>{cat.value}</span>
                          <span className="text-[10px] text-slate-400">
                            ({cat.count})
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Wyniki wykrywania kolizji trasy z działkami */}
        {collisionPlotIds !== null && (
          <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600" />
                Wykryte kolizje trasy z działkami: {collisionPlotIds.length}
              </p>
              <button
                type="button"
                onClick={() => setCollisionPlotIds(null)}
                className="text-[11px] font-semibold text-amber-800 hover:underline"
              >
                Wyczyść zaznaczenie
              </button>
            </div>
            {collisionPlotIds.length === 0 ? (
              <p className="text-xs text-amber-800">
                Żadna załadowana działka z aktywnego projektu nie przecina się z
                widocznymi warstwami trasy.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {collisionPlotIds.map((pid) => {
                  const pl = projectPlots.find((p) => p.id === pid);
                  if (!pl) return null;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => handleFocusPlot(pid)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-xs font-bold text-slate-900 inline-flex items-center gap-1.5 transition"
                      title="Przybliż na mapie i przypnij"
                    >
                      <MapPin className="w-3 h-3 text-amber-600" />
                      Dz. {pl.number}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({pl.status})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Kontener mapy + interaktywna legenda statusów */}
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-[1000] h-screen w-screen bg-white flex flex-col'
            : 'bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden'
        }
      >
        <div className="px-4 py-2.5 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap md:flex-nowrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
            {ALL_PLOT_STATUSES.map((status) => {
              const color = STATUS_COLOR_MAP[status]?.fill || '#64748b';
              const checked = visibleStatuses[status];
              return (
                <label
                  key={status}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border cursor-pointer transition text-[11px] ${
                    checked
                      ? 'bg-white border-slate-200 text-slate-800 font-semibold'
                      : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setVisibleStatuses((prev) => ({
                        ...prev,
                        [status]: !prev[status],
                      }))
                    }
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{status}</span>
                </label>
              );
            })}
          </div>

          <div className="text-slate-500 font-medium flex items-center gap-2.5 shrink-0 ml-auto whitespace-nowrap">
            {loadingProjectGeoms && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
            )}
            <span>
              Geometria ULDK: <strong>{loadedCount}</strong> /{' '}
              {plotsWithTeryt.length} działek
            </span>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
              title={
                isFullscreen
                  ? 'Zmniejsz mapę (Esc)'
                  : 'Powiększ mapę na pełny ekran'
              }
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  Zmniejsz
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  Pełny ekran
                </>
              )}
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-1 lg:grid-cols-12 ${
            isFullscreen ? 'flex-1 min-h-0' : ''
          }`}
        >
          <div
            className={`lg:col-span-8 ${
              isFullscreen ? 'h-full min-h-[360px]' : 'h-[540px]'
            }`}
            style={{ minHeight: isFullscreen ? '360px' : '460px' }}
          >
            <div
              ref={mapContainerRef}
              className="w-full h-full z-0"
            />
          </div>

          {/* Stały boczny panel podglądu działki */}
          <aside
            className={`lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between overflow-y-auto crm-scroll ${
              isFullscreen ? 'lg:h-full' : 'min-h-[340px] lg:h-[540px]'
            }`}
          >
            {previewPlot ? (
              (() => {
                const stats = getPlotConsentStats(previewPlot);
                const trips = getPlotTripsCount(previewPlot);
                const alerts = getPlotSlaAlerts(previewPlot, slaThresholds);
                const isPinned = pinnedPlotId === previewPlot.id;

                return (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-1.5 ${
                            isPinned
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {isPinned ? (
                            <>
                              <Pin className="w-3 h-3" />
                              Przypięta kliknięciem
                            </>
                          ) : (
                            'Podgląd po najechaniu'
                          )}
                        </span>
                        <h4 className="text-lg font-extrabold text-slate-900 font-display">
                          Działka nr {previewPlot.number}
                        </h4>
                        <p className="text-xs text-slate-500">
                          Obręb: <strong>{activeProject.precinct}</strong>
                        </p>
                        {previewPlot.teryt && (
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {previewPlot.teryt}
                          </p>
                        )}
                      </div>

                      {isPinned && (
                        <button
                          type="button"
                          onClick={() => setPinnedPlotId(null)}
                          className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
                        >
                          <PinOff className="w-3.5 h-3.5" />
                          Odepnij
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">
                          Status
                        </span>
                        <span className="text-xs font-bold text-slate-900">
                          {previewPlot.status}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">
                          Wyjazdy w teren
                        </span>
                        <span className="text-xs font-bold text-slate-900">
                          {trips}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          Postęp udziałów / zgód
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {stats.consentedCount}/{stats.totalOwners} ({stats.percent}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all"
                          style={{ width: `${stats.percent}%` }}
                        />
                      </div>
                    </div>

                    {alerts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {alerts.map((a) => (
                          <span
                            key={a.code}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {a.label}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-slate-500" />
                        Właściciele ({previewPlot.owners.length})
                      </p>
                      {previewPlot.owners.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">
                          Brak przypisanych właścicieli.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-[150px] overflow-y-auto crm-scroll pr-1">
                          {previewPlot.owners.map((owner) => (
                            <div
                              key={owner.id}
                              className="p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {owner.name}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  Udział: {owner.share} • {owner.status}
                                </p>
                              </div>
                              {owner.phone && (
                                <a
                                  href={`tel:${sanitizePhoneForTel(owner.phone)}`}
                                  className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                                  title={`Zadzwoń: ${owner.phone}`}
                                >
                                  <Phone className="w-3 h-3" />
                                  {owner.phone}
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenPlot(previewPlot.id)}
                      className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Otwórz pełną kartę
                    </button>
                  </div>
                );
              })()
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-500 space-y-2">
                <MapPin className="w-8 h-8 text-slate-300" />
                <p className="text-xs font-bold text-slate-700">
                  Najedź na działkę na mapie
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed max-w-[240px]">
                  Zobaczysz tu od razu właścicieli, telefony, postęp udziałów,
                  liczbę wyjazdów i alerty SLA. Kliknij działkę, aby ją
                  przypiąć.
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};
