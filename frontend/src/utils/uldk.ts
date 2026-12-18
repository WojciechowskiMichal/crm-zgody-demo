export interface UldkParcelResult {
  teryt: string;
  parcel: string;
  region: string;
  commune: string;
  wkt: string;
  polygons: [number, number][][][]; // [polygon][ring][lat, lng]
  centroid: [number, number] | null;
}

/**
 * Parses WKT POLYGON or MULTIPOLYGON (optionally prefixed with SRID=4326;)
 * into Leaflet-compatible [lat, lng] coordinate arrays.
 */
export function parseWktToLatLngPolygons(wkt: string): [number, number][][][] {
  if (!wkt) return [];
  const cleaned = wkt.replace(/^SRID=\d+;/i, '').trim();

  const parseRing = (ringText: string): [number, number][] => {
    return ringText
      .split(',')
      .map((pair) => {
        const parts = pair.trim().split(/\s+/);
        if (parts.length < 2) return null;
        const lng = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
        return [lat, lng] as [number, number];
      })
      .filter((pt): pt is [number, number] => pt !== null);
  };

  const parseRingsGroup = (groupText: string): [number, number][][] => {
    const rings: [number, number][][] = [];
    const ringMatches = groupText.match(/\(([^()]+)\)/g);
    if (!ringMatches) return rings;
    for (const r of ringMatches) {
      const inner = r.slice(1, -1);
      const pts = parseRing(inner);
      if (pts.length >= 3) rings.push(pts);
    }
    return rings;
  };

  if (/^MULTIPOLYGON\s*\(/i.test(cleaned)) {
    const body = cleaned.replace(/^MULTIPOLYGON\s*\(/i, '').slice(0, -1);
    const polygons: [number, number][][][] = [];
    // Split top-level polygon groups ((...))
    let depth = 0;
    let start = -1;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '(') {
        if (depth === 0) start = i;
        depth++;
      } else if (body[i] === ')') {
        depth--;
        if (depth === 0 && start !== -1) {
          const group = body.slice(start + 1, i);
          const rings = parseRingsGroup(group);
          if (rings.length > 0) polygons.push(rings);
          start = -1;
        }
      }
    }
    return polygons;
  }

  if (/^POLYGON\s*\(/i.test(cleaned)) {
    const body = cleaned.replace(/^POLYGON\s*\(/i, '').slice(0, -1);
    const rings = parseRingsGroup(body);
    return rings.length > 0 ? [rings] : [];
  }

  return [];
}

export function computeCentroid(
  polygons: [number, number][][][]
): [number, number] | null {
  const outer = polygons[0]?.[0];
  if (!outer || outer.length === 0) return null;
  let sumLat = 0;
  let sumLng = 0;
  for (const [lat, lng] of outer) {
    sumLat += lat;
    sumLng += lng;
  }
  return [sumLat / outer.length, sumLng / outer.length];
}

export async function fetchUldkParcel(
  query: string,
  signal?: AbortSignal
): Promise<UldkParcelResult | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const isTerytId = /^\d{6}_\d\.\d{4}\..+/.test(trimmed);
  const requestType = isTerytId ? 'GetParcelById' : 'GetParcelByIdOrName';
  const url = `https://uldk.gugik.gov.pl/?request=${requestType}&id=${encodeURIComponent(
    trimmed
  )}&result=geom_wkt,teryt,parcel,region,commune&srid=4326`;

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Błąd HTTP ${response.status} z usługi ULDK`);
  }

  const text = await response.text();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2 || lines[0] !== '0') {
    return null;
  }

  const [wkt, teryt, parcel, region, commune] = lines[1].split('|');
  if (!wkt) return null;

  const polygons = parseWktToLatLngPolygons(wkt);
  if (polygons.length === 0) return null;

  return {
    teryt: teryt || trimmed,
    parcel: parcel || '',
    region: region || '',
    commune: commune || '',
    wkt,
    polygons,
    centroid: computeCentroid(polygons),
  };
}
