export type RouteLayerColor = 'cyan' | 'orange' | 'indigo' | 'rose' | 'emerald';
export type RouteLayerStyle = 'solid' | 'dashed';

export interface GeoJsonFeature {
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: any;
  };
  properties?: Record<string, unknown> | null;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

export interface UploadedRouteLayer {
  id: string;
  name: string;
  visible: boolean;
  color: RouteLayerColor;
  weight: number;
  style: RouteLayerStyle;
  categoryField?: string;
  hiddenCategories?: string[];
  geojson: GeoJsonFeatureCollection;
}

export const ROUTE_COLOR_PALETTE: Record<
  RouteLayerColor,
  { hex: string; label: string; badgeClass: string }
> = {
  cyan: {
    hex: '#06b6d4',
    label: 'Cyan',
    badgeClass: 'bg-cyan-500',
  },
  orange: {
    hex: '#f97316',
    label: 'Pomarańczowy',
    badgeClass: 'bg-orange-500',
  },
  indigo: {
    hex: '#4f46e5',
    label: 'Indygo',
    badgeClass: 'bg-indigo-600',
  },
  rose: {
    hex: '#e11d48',
    label: 'Różowy / Czerwony',
    badgeClass: 'bg-rose-600',
  },
  emerald: {
    hex: '#10b981',
    label: 'Szmaragdowy',
    badgeClass: 'bg-emerald-500',
  },
};

const COLOR_CYCLE: RouteLayerColor[] = [
  'cyan',
  'orange',
  'indigo',
  'rose',
  'emerald',
];

const QGIS_CATEGORY_COLORS: Array<{ match: string[]; hex: string }> = [
  { match: ['wykop'], hex: '#f97316' },
  { match: ['przecisk'], hex: '#2563eb' },
  { match: ['przyłącze ziemne', 'przylacze ziemne'], hex: '#d946ef' },
  { match: ['kanalizacja opl'], hex: '#ea580c' },
  { match: ['kanalizacja inne'], hex: '#94a3b8' },
  {
    match: ['napowietrzna tnt', 'napowietrzna td', 'td', 'tnt'],
    hex: '#ef4444',
  },
  { match: ['napowietrzna opl', 'opl'], hex: '#fb923c' },
  { match: ['napowietrzna inne'], hex: '#9ca3af' },
  {
    match: ['napowietrzna nowa', 'projektowany', 'projektowana'],
    hex: '#06b6d4',
  },
  {
    match: ['przyłącze napowietrzne', 'przylacze napowietrzne'],
    hex: '#a16207',
  },
  { match: ['brak danych', 'nieokreślone', 'brak'], hex: '#111827' },
];

const FALLBACK_CATEGORY_HEX = [
  '#0ea5e9',
  '#8b5cf6',
  '#10b981',
  '#ec4899',
  '#eab308',
  '#14b8a6',
  '#6366f1',
  '#f43f5e',
  '#84cc16',
];

const CATEGORY_KEY_PRIORITY = [
  'rodzaj',
  'typ',
  'kategoria',
  'forma',
  'type',
  'status',
  'wlasciciel',
  'właściciel',
  'layer',
  'warstwa',
  'name',
];

export function getAvailablePropertyKeys(features: GeoJsonFeature[]): string[] {
  const keys = new Set<string>();
  for (const f of features) {
    if (!f?.properties) continue;
    for (const k of Object.keys(f.properties)) {
      keys.add(k);
    }
  }
  return Array.from(keys);
}

export function detectCategoryField(features: GeoJsonFeature[]): string | undefined {
  const keys = getAvailablePropertyKeys(features);
  if (keys.length === 0) return undefined;

  for (const candidate of CATEGORY_KEY_PRIORITY) {
    const found = keys.find((k) => k.toLowerCase() === candidate);
    if (found) {
      // Sprawdź czy ma chociaż 1 wartość lub 2 różne wartości
      const vals = new Set(
        features.map((f) => String(f.properties?.[found] ?? '').trim()).filter(Boolean)
      );
      if (vals.size >= 2) return found;
    }
  }

  // Jeśli żadne z 2+ wartościami, wybierz pierwsze z priorytetu które ma jakąkolwiek wartość
  for (const candidate of CATEGORY_KEY_PRIORITY) {
    const found = keys.find((k) => k.toLowerCase() === candidate);
    if (found) return found;
  }

  return undefined;
}

export function getFeatureCategoryValue(
  feature: GeoJsonFeature,
  categoryField?: string
): string {
  if (!categoryField) return 'Wszystkie obiekty';
  const raw = feature?.properties?.[categoryField];
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return 'Brak danych';
  }
  return String(raw).trim();
}

export function getCategoryColorHex(
  categoryValue: string,
  fallbackHex: string
): string {
  const normalized = categoryValue.trim().toLowerCase();
  for (const entry of QGIS_CATEGORY_COLORS) {
    if (entry.match.includes(normalized)) return entry.hex;
  }
  for (const entry of QGIS_CATEGORY_COLORS) {
    if (entry.match.some((m) => m.length >= 4 && normalized.includes(m))) {
      return entry.hex;
    }
  }
  if (normalized === 'wszystkie obiekty') return fallbackHex;

  // Deterministyczny kolor z palety dla niestandardowych wartości
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) | 0;
  }
  return FALLBACK_CATEGORY_HEX[Math.abs(hash) % FALLBACK_CATEGORY_HEX.length];
}

export interface RouteCategorySummary {
  value: string;
  count: number;
  colorHex: string;
  visible: boolean;
}

export function getLayerCategories(
  layer: UploadedRouteLayer
): RouteCategorySummary[] {
  const fallbackHex = ROUTE_COLOR_PALETTE[layer.color]?.hex || '#06b6d4';
  if (!layer.categoryField) return [];

  const counts = new Map<string, number>();
  for (const f of layer.geojson.features) {
    const val = getFeatureCategoryValue(f, layer.categoryField);
    counts.set(val, (counts.get(val) || 0) + 1);
  }

  const hidden = new Set(layer.hiddenCategories || []);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({
      value,
      count,
      colorHex: getCategoryColorHex(value, fallbackHex),
      visible: !hidden.has(value),
    }));
}

function stripExtension(filename: string): string {
  return filename.replace(/\.(geojson|json|kml)$/i, '').trim() || 'Warstwa trasy';
}

function findFirstCoordinate(coords: any): [number, number] | null {
  if (!Array.isArray(coords) || coords.length === 0) return null;
  if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    return [coords[0], coords[1]];
  }
  for (const item of coords) {
    const found = findFirstCoordinate(item);
    if (found) return found;
  }
  return null;
}

export function validateEpsg4326(fc: GeoJsonFeatureCollection): void {
  for (const f of fc.features) {
    if (!f?.geometry?.coordinates) continue;
    const pt = findFirstCoordinate(f.geometry.coordinates);
    if (!pt) continue;
    const [lng, lat] = pt;
    if (
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      Math.abs(lng) > 180 ||
      Math.abs(lat) > 90
    ) {
      throw new Error(
        'Współrzędne wykraczają poza układ EPSG:4326 (WGS 84) — prawdopodobnie wgrano plik w układzie PUWG 1992 lub PUWG 2000. Wyeksportuj warstwę z QGIS/ZWCAD jako GeoJSON (EPSG:4326) lub KML.'
      );
    }
    return;
  }
}

function parseKmlCoords(text: string): number[][] {
  return text
    .trim()
    .split(/\s+/)
    .map((tuple) => {
      const parts = tuple.split(',').map((v) => parseFloat(v.trim()));
      if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
        return null;
      }
      return [parts[0], parts[1]];
    })
    .filter((pt): pt is number[] => pt !== null);
}

function parseKmlGeometryNode(node: Element): { type: string; coordinates: any }[] {
  const tag = node.localName;
  if (tag === 'Point') {
    const coordEl = node.getElementsByTagNameNS('*', 'coordinates')[0];
    const pts = coordEl ? parseKmlCoords(coordEl.textContent || '') : [];
    return pts.length > 0 ? [{ type: 'Point', coordinates: pts[0] }] : [];
  }
  if (tag === 'LineString') {
    const coordEl = node.getElementsByTagNameNS('*', 'coordinates')[0];
    const pts = coordEl ? parseKmlCoords(coordEl.textContent || '') : [];
    return pts.length >= 2 ? [{ type: 'LineString', coordinates: pts }] : [];
  }
  if (tag === 'Polygon') {
    const outer = node.getElementsByTagNameNS('*', 'outerBoundaryIs')[0];
    const outerCoordsEl = outer?.getElementsByTagNameNS('*', 'coordinates')[0];
    const outerRing = outerCoordsEl
      ? parseKmlCoords(outerCoordsEl.textContent || '')
      : [];
    if (outerRing.length < 3) return [];
    const rings: number[][][] = [outerRing];
    const inners = Array.from(node.getElementsByTagNameNS('*', 'innerBoundaryIs'));
    for (const inner of inners) {
      const innerCoordsEl = inner.getElementsByTagNameNS('*', 'coordinates')[0];
      const innerRing = innerCoordsEl
        ? parseKmlCoords(innerCoordsEl.textContent || '')
        : [];
      if (innerRing.length >= 3) rings.push(innerRing);
    }
    return [{ type: 'Polygon', coordinates: rings }];
  }
  if (tag === 'MultiGeometry') {
    const out: { type: string; coordinates: any }[] = [];
    for (const child of Array.from(node.children)) {
      out.push(...parseKmlGeometryNode(child));
    }
    return out;
  }
  return [];
}

export function parseKmlToGeoJson(
  xmlText: string,
  fallbackLayerName: string
): GeoJsonFeatureCollection {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const parseError = doc.getElementsByTagName('parsererror')[0];
  if (parseError) {
    throw new Error('Nieprawidłowa składnia pliku KML.');
  }

  const features: GeoJsonFeature[] = [];

  const walk = (el: Element, folderName: string | null) => {
    const tag = el.localName;
    if (tag === 'Folder') {
      const nameEl = Array.from(el.children).find((c) => c.localName === 'name');
      const nextFolder = nameEl?.textContent?.trim() || folderName;
      for (const child of Array.from(el.children)) {
        walk(child, nextFolder);
      }
      return;
    }

    if (tag === 'Placemark') {
      const props: Record<string, unknown> = {};
      if (folderName) {
        props.layer = folderName;
      }
      const nameEl = Array.from(el.children).find((c) => c.localName === 'name');
      if (nameEl?.textContent?.trim()) {
        props.name = nameEl.textContent.trim();
      }
      const descEl = Array.from(el.children).find(
        (c) => c.localName === 'description'
      );
      if (descEl?.textContent?.trim()) {
        props.description = descEl.textContent.trim();
      }

      const dataNodes = Array.from(el.getElementsByTagNameNS('*', 'Data'));
      for (const dn of dataNodes) {
        const key = dn.getAttribute('name');
        const val = dn.getElementsByTagNameNS('*', 'value')[0]?.textContent;
        if (key && val !== undefined && val !== null) {
          props[key] = val.trim();
        }
      }
      const simpleNodes = Array.from(
        el.getElementsByTagNameNS('*', 'SimpleData')
      );
      for (const sn of simpleNodes) {
        const key = sn.getAttribute('name');
        if (key && sn.textContent !== null) {
          props[key] = sn.textContent.trim();
        }
      }

      for (const child of Array.from(el.children)) {
        const geoms = parseKmlGeometryNode(child);
        for (const geom of geoms) {
          features.push({
            type: 'Feature',
            geometry: geom,
            properties: Object.keys(props).length > 0 ? props : { layer: fallbackLayerName },
          });
        }
      }
      return;
    }

    for (const child of Array.from(el.children)) {
      walk(child, folderName);
    }
  };

  if (doc.documentElement) {
    walk(doc.documentElement, null);
  }

  return { type: 'FeatureCollection', features };
}

function extractLayerAttribute(props?: Record<string, unknown> | null): string | null {
  if (!props) return null;
  const candidateKeys = [
    'layer',
    'Layer',
    'LAYER',
    'warstwa',
    'Warstwa',
    'WARSTWA',
    'folder',
    'Folder',
  ];
  for (const key of candidateKeys) {
    const val = props[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function pickInitialColor(layerName: string, index: number): RouteLayerColor {
  const lower = layerName.toLowerCase();
  if (lower.includes('napowietrzn')) return 'orange';
  if (lower.includes('doziemn') || lower.includes('ziem')) return 'cyan';
  if (lower.includes('studni') || lower.includes('zasob')) return 'indigo';
  if (lower.includes('słup') || lower.includes('slup')) return 'rose';
  if (lower.includes('projekt') || lower.includes('zgoda')) return 'emerald';
  return COLOR_CYCLE[index % COLOR_CYCLE.length];
}

export const MAX_ROUTE_FILE_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_ROUTE_FEATURES = 100000;

export function parseRouteFileToLayers(
  filename: string,
  content: string,
  existingCount = 0
): UploadedRouteLayer[] {
  if (new Blob([content]).size > MAX_ROUTE_FILE_SIZE_BYTES) {
    throw new Error(
      `Plik "${filename}" przekracza maksymalny rozmiar 50 MB.`
    );
  }
  const baseName = stripExtension(filename);
  const isKml = /\.kml$/i.test(filename);

  let fc: GeoJsonFeatureCollection;

  if (isKml) {
    fc = parseKmlToGeoJson(content, baseName);
  } else {
    let parsed: any;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error(`Plik "${filename}" nie jest poprawnym plikiem GeoJSON/JSON.`);
    }

    if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      fc = {
        type: 'FeatureCollection',
        features: parsed.features.filter((f: any) => f && f.geometry),
      };
    } else if (parsed?.type === 'Feature' && parsed.geometry) {
      fc = { type: 'FeatureCollection', features: [parsed] };
    } else if (parsed?.type && parsed?.coordinates) {
      fc = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: parsed, properties: {} }],
      };
    } else {
      throw new Error(
        `Plik "${filename}" nie zawiera poprawnej struktury GeoJSON (FeatureCollection / Feature).`
      );
    }
  }

  if (fc.features.length === 0) {
    throw new Error(`Plik "${filename}" nie zawiera żadnych obiektów geometrycznych.`);
  }
  if (fc.features.length > MAX_ROUTE_FEATURES) {
    throw new Error(
      `Plik "${filename}" zawiera ${fc.features.length} obiektów (maksymalnie ${MAX_ROUTE_FEATURES}). Podziel warstwę na mniejsze pliki.`
    );
  }

  validateEpsg4326(fc);

  // Podział na osobne warstwy wg properties.layer / warstwa / folder
  const grouped = new Map<string, GeoJsonFeature[]>();
  for (const feature of fc.features) {
    const layerName = extractLayerAttribute(feature.properties) || baseName;
    const list = grouped.get(layerName) || [];
    list.push(feature);
    grouped.set(layerName, list);
  }

  const layers: UploadedRouteLayer[] = [];
  let idx = existingCount;
  for (const [layerName, features] of grouped.entries()) {
    const categoryField = detectCategoryField(features);
    layers.push({
      id: `route-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      name: layerName,
      visible: true,
      color: pickInitialColor(layerName, idx),
      weight: 4,
      style: 'solid',
      categoryField,
      hiddenCategories: [],
      geojson: { type: 'FeatureCollection', features },
    });
    idx++;
  }

  return layers;
}

export function loadProjectRouteLayers(projectId: string): UploadedRouteLayer[] {
  if (typeof localStorage === 'undefined' || !projectId) return [];
  try {
    const raw = localStorage.getItem(`crm_zgody_route_layers_${projectId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjectRouteLayers(
  projectId: string,
  layers: UploadedRouteLayer[]
): void {
  if (typeof localStorage === 'undefined' || !projectId) return;
  try {
    localStorage.setItem(
      `crm_zgody_route_layers_${projectId}`,
      JSON.stringify(layers)
    );
  } catch {
    // ignore storage quota errors
  }
}

// --- Geometria: wykrywanie kolizji trasy z wielokątami działek ---

function pointInRing(pt: [number, number], ring: [number, number][]): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(
  pt: [number, number],
  rings: [number, number][][]
): boolean {
  if (rings.length === 0 || !pointInRing(pt, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(pt, rings[i])) return false;
  }
  return true;
}

function orientation(
  p: [number, number],
  q: [number, number],
  r: [number, number]
): number {
  const val = (q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(
  p: [number, number],
  q: [number, number],
  r: [number, number]
): boolean {
  return (
    q[0] <= Math.max(p[0], r[0]) + 1e-12 &&
    q[0] >= Math.min(p[0], r[0]) - 1e-12 &&
    q[1] <= Math.max(p[1], r[1]) + 1e-12 &&
    q[1] >= Math.min(p[1], r[1]) - 1e-12
  );
}

function segmentsIntersect(
  p1: [number, number],
  q1: [number, number],
  p2: [number, number],
  q2: [number, number]
): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

function lineIntersectsPolygon(
  linePts: [number, number][],
  rings: [number, number][][]
): boolean {
  for (const pt of linePts) {
    if (pointInPolygonRings(pt, rings)) return true;
  }
  const outer = rings[0];
  if (!outer || outer.length < 2) return false;
  for (let i = 0; i < linePts.length - 1; i++) {
    const a1 = linePts[i];
    const a2 = linePts[i + 1];
    for (let j = 0; j < outer.length - 1; j++) {
      if (segmentsIntersect(a1, a2, outer[j], outer[j + 1])) return true;
    }
    if (
      outer.length > 2 &&
      segmentsIntersect(a1, a2, outer[outer.length - 1], outer[0])
    ) {
      return true;
    }
  }
  return false;
}

function toLatLngPair(coord: number[]): [number, number] {
  return [coord[1], coord[0]];
}

export function doesRouteIntersectPlot(
  plotPolygons: [number, number][][][],
  visibleLayers: UploadedRouteLayer[]
): boolean {
  if (plotPolygons.length === 0 || visibleLayers.length === 0) return false;

  for (const layer of visibleLayers) {
    if (!layer.visible) continue;
    const hidden = new Set(layer.hiddenCategories || []);

    for (const feature of layer.geojson.features) {
      if (!feature?.geometry) continue;
      if (layer.categoryField) {
        const cat = getFeatureCategoryValue(feature, layer.categoryField);
        if (hidden.has(cat)) continue;
      }

      const { type, coordinates } = feature.geometry;
      for (const rings of plotPolygons) {
        if (type === 'Point' && Array.isArray(coordinates)) {
          if (pointInPolygonRings(toLatLngPair(coordinates), rings)) return true;
        } else if (type === 'MultiPoint' && Array.isArray(coordinates)) {
          for (const pt of coordinates) {
            if (pointInPolygonRings(toLatLngPair(pt), rings)) return true;
          }
        } else if (type === 'LineString' && Array.isArray(coordinates)) {
          const line = coordinates.map(toLatLngPair);
          if (lineIntersectsPolygon(line, rings)) return true;
        } else if (type === 'MultiLineString' && Array.isArray(coordinates)) {
          for (const lineCoords of coordinates) {
            const line = lineCoords.map(toLatLngPair);
            if (lineIntersectsPolygon(line, rings)) return true;
          }
        } else if (type === 'Polygon' && Array.isArray(coordinates)) {
          for (const r of coordinates) {
            const line = r.map(toLatLngPair);
            if (lineIntersectsPolygon(line, rings)) return true;
          }
        } else if (type === 'MultiPolygon' && Array.isArray(coordinates)) {
          for (const poly of coordinates) {
            for (const r of poly) {
              const line = r.map(toLatLngPair);
              if (lineIntersectsPolygon(line, rings)) return true;
            }
          }
        }
      }
    }
  }
  return false;
}
