import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Route,
  Search,
  Sun,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  CurrentWeather,
  DailyForecast,
  Plot,
  PlotStatus,
  Project,
  Trip,
  UserAccount,
} from '../types/crm';
import { fetchUldkParcel } from '../utils/uldk';
import {
  fetchWeather,
  mapWmoCode,
  searchLocation,
  WeatherIconKey,
} from '../utils/weather';

interface TripsCalendarViewProps {
  projects: Project[];
  plots: Plot[];
  trips: Trip[];
  activeProjectId: string;
  currentUser: UserAccount;
  defaultWeatherCity?: string;
  onCreateTrip: (trip: {
    projectId: string;
    locality: string;
    dateFrom: string;
    dateTo: string;
    plotIds: string[];
  }) => Promise<void>;
  onDeleteTrip: (tripId: string) => Promise<void>;
}

function WeatherIcon({
  iconKey,
  className = 'w-4 h-4',
}: {
  iconKey: WeatherIconKey;
  className?: string;
}) {
  switch (iconKey) {
    case 'sun':
      return <Sun className={`${className} text-amber-500`} />;
    case 'cloud-sun':
      return <CloudSun className={`${className} text-amber-400`} />;
    case 'cloud':
      return <Cloud className={`${className} text-slate-400`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-400`} />;
    case 'rain':
      return <CloudRain className={`${className} text-blue-500`} />;
    case 'snow':
      return <CloudSnow className={`${className} text-sky-400`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-purple-500`} />;
  }
}

const MONTH_NAMES_PL = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];

function formatDateYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * sinLon * sinLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function buildGoogleMapsDirectionsUrl(
  orderedIds: string[],
  plotsList: Plot[],
  coordsByPlotId: Record<string, [number, number]>,
  fallbackLocality: string
): string {
  const waypoints = orderedIds
    .map((id) => {
      const c = coordsByPlotId[id];
      if (c) return `${c[0].toFixed(6)},${c[1].toFixed(6)}`;
      const pl = plotsList.find((p) => p.id === id);
      return encodeURIComponent(
        `${fallbackLocality} działka ${pl?.number || id}`
      );
    })
    .filter(Boolean);

  if (waypoints.length === 0) return 'https://www.google.com/maps';
  if (waypoints.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${waypoints[0]}`;
  }
  return `https://www.google.com/maps/dir/${waypoints.join('/')}`;
}

export const TripsCalendarView: React.FC<TripsCalendarViewProps> = ({
  projects,
  plots,
  trips,
  activeProjectId,
  currentUser,
  defaultWeatherCity = 'Karpacz',
  onCreateTrip,
  onDeleteTrip,
}) => {
  const canCreateTrip = currentUser.role !== 'PROJEKTANT';
  const canDeleteTrip =
    currentUser.role === 'PMO' || currentUser.role === 'IT';
  // 1. Widget szybkiego sprawdzenia pogody
  const [weatherQuery, setWeatherQuery] = useState(defaultWeatherCity);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [currentWeather, setCurrentWeather] = useState<CurrentWeather | null>(
    null
  );
  const [quickDaily, setQuickDaily] = useState<DailyForecast[]>([]);

  // 2. Kreator nowego wyjazdu
  const [tripProjectId, setTripProjectId] = useState(activeProjectId);
  const [selectedPlotIds, setSelectedPlotIds] = useState<string[]>([]);
  const [tripLocation, setTripLocation] = useState(defaultWeatherCity);
  const [tripDateFrom, setTripDateFrom] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [tripDateTo, setTripDateTo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 10);
  });
  const [tripNotes, setTripNotes] = useState('');
  const [tripCoords, setTripCoords] = useState<{
    lat: number;
    lon: number;
    name: string;
  } | null>(null);
  const [tripForecasts, setTripForecasts] = useState<DailyForecast[]>([]);
  const [tripWeatherLoading, setTripWeatherLoading] = useState(false);
  const [tripWeatherError, setTripWeatherError] = useState('');

  // 3. Kalendarz i podgląd szczegółów
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(
    trips[0] || null
  );
  const [forecastsByLocality, setForecastsByLocality] = useState<
    Record<string, DailyForecast[]>
  >({});

  // 4. Optymalizacja kolejności trasy (ULDK centroidy + najbliższy sąsiad)
  const uldkCentroidCacheRef = useRef<Record<string, [number, number] | null>>(
    {}
  );
  const [plotCoordsMap, setPlotCoordsMap] = useState<
    Record<string, [number, number]>
  >({});
  const [optimizingWizard, setOptimizingWizard] = useState(false);
  const [optimizingDetail, setOptimizingDetail] = useState(false);
  const [routeInfoMsg, setRouteInfoMsg] = useState<string | null>(null);
  const [detailPlotOrder, setDetailPlotOrder] = useState<string[]>([]);

  useEffect(() => {
    setDetailPlotOrder(selectedTrip ? [...selectedTrip.plotIds] : []);
    setRouteInfoMsg(null);
  }, [selectedTrip]);

  const moveItemInOrder = (list: string[], index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const copy = [...list];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    return copy;
  };

  const optimizePlotOrder = async (
    ids: string[],
    locality: string,
    mode: 'wizard' | 'detail'
  ) => {
    if (ids.length < 2) return;
    if (mode === 'wizard') setOptimizingWizard(true);
    else setOptimizingDetail(true);
    setRouteInfoMsg(null);

    try {
      let baseCoords: [number, number] = [51.11, 15.585];
      try {
        const locs = await searchLocation(locality || defaultWeatherCity);
        if (locs.length > 0) {
          baseCoords = [locs[0].latitude, locs[0].longitude];
        }
      } catch {
        // fallback baseCoords
      }

      const nextCoords: Record<string, [number, number]> = {
        ...plotCoordsMap,
      };
      let uldkCount = 0;

      await Promise.all(
        ids.map(async (id, idx) => {
          const pl = plots.find((p) => p.id === id);
          const teryt = pl?.teryt?.trim();
          if (teryt) {
            if (uldkCentroidCacheRef.current[teryt] === undefined) {
              try {
                const res = await fetchUldkParcel(teryt);
                uldkCentroidCacheRef.current[teryt] = res?.centroid || null;
              } catch {
                uldkCentroidCacheRef.current[teryt] = null;
              }
            }
            const cached = uldkCentroidCacheRef.current[teryt];
            if (cached) {
              nextCoords[id] = cached;
              uldkCount++;
              return;
            }
          }
          // Przybliżenie w obrębie miejscowości, gdy brak centroidu z ULDK
          const angle = (idx * 137.5 * Math.PI) / 180;
          const radius = 0.002 + idx * 0.0004;
          nextCoords[id] = [
            baseCoords[0] + Math.sin(angle) * radius,
            baseCoords[1] + Math.cos(angle) * radius,
          ];
        })
      );

      setPlotCoordsMap(nextCoords);

      // Algorytm najbliższego sąsiada
      const remaining = [...ids];
      const ordered: string[] = [remaining.shift()!];
      while (remaining.length > 0) {
        const lastId = ordered[ordered.length - 1];
        const lastPt = nextCoords[lastId] || baseCoords;
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const candidatePt = nextCoords[remaining[i]] || baseCoords;
          const dist = haversineKm(lastPt, candidatePt);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        ordered.push(remaining.splice(bestIdx, 1)[0]);
      }

      if (mode === 'wizard') {
        setSelectedPlotIds(ordered);
      } else {
        setDetailPlotOrder(ordered);
      }

      setRouteInfoMsg(
        uldkCount > 0
          ? `Zoptymalizowano trasę (${uldkCount}/${ids.length} działek z dokładnym centroidem ULDK).`
          : 'Zoptymalizowano kolejność na podstawie przybliżenia dla obrębu.'
      );
    } finally {
      if (mode === 'wizard') setOptimizingWizard(false);
      else setOptimizingDetail(false);
    }
  };

  const getProjectName = (projectId: string) =>
    projects.find((p) => p.id === projectId)?.name || 'Projekt';

  // Pobieranie prognozy Open-Meteo dla miejscowości występujących w wyjazdach
  useEffect(() => {
    const localities = Array.from(
      new Set(trips.map((t) => t.locality.trim()).filter(Boolean))
    );
    localities.forEach(async (loc) => {
      if (forecastsByLocality[loc]) return;
      try {
        const res = await searchLocation(loc);
        if (res.length === 0) return;
        const { daily } = await fetchWeather(
          res[0].latitude,
          res[0].longitude,
          res[0].name,
          res[0].country
        );
        setForecastsByLocality((prev) => ({ ...prev, [loc]: daily }));
      } catch {
        // Ignoruj błąd sieci dla podglądu prognozy w kalendarzu
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips]);

  const handleQuickWeatherCheck = async (cityToCheck?: string) => {
    const q = (cityToCheck ?? weatherQuery).trim();
    if (!q) return;
    setWeatherLoading(true);
    setWeatherError('');
    try {
      const results = await searchLocation(q);
      if (results.length === 0) {
        setWeatherError(`Nie znaleziono miejscowości „${q}”.`);
        setWeatherLoading(false);
        return;
      }
      const best = results[0];
      const { current, daily } = await fetchWeather(
        best.latitude,
        best.longitude,
        best.name,
        best.country
      );
      setCurrentWeather(current);
      setQuickDaily(daily.slice(0, 7));
    } catch {
      setWeatherError(
        'Brak połączenia z API pogodowym Open-Meteo. Sprawdź internet lub spróbuj ponownie.'
      );
    } finally {
      setWeatherLoading(false);
    }
  };

  // Automatyczne pobranie pogody dla widgetu przy pierwszym otwarciu
  useEffect(() => {
    handleQuickWeatherCheck(defaultWeatherCity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultWeatherCity]);

  const TRIP_ALLOWED_PLOT_STATUSES: ReadonlySet<PlotStatus> = new Set([
    'W biurze',
    'W terenie',
    'Poczta',
    'Po stronie Projektanta',
  ]);

  const projectPlotsForWizard = useMemo(
    () =>
      plots.filter(
        (p) =>
          p.projectId === tripProjectId &&
          TRIP_ALLOWED_PLOT_STATUSES.has(p.status)
      ),
    [plots, tripProjectId]
  );

  useEffect(() => {
    setSelectedPlotIds([]);
  }, [tripProjectId]);

  const handleFetchTripWeather = async (): Promise<{
    coords: { lat: number; lon: number; name: string };
    forecasts: DailyForecast[];
  } | null> => {
    if (!tripLocation.trim()) return null;
    setTripWeatherLoading(true);
    setTripWeatherError('');
    try {
      const results = await searchLocation(tripLocation.trim());
      if (results.length === 0) {
        setTripWeatherError(
          `Nie znaleziono miejscowości „${tripLocation.trim()}”.`
        );
        return null;
      }
      const best = results[0];
      const { daily } = await fetchWeather(
        best.latitude,
        best.longitude,
        best.name,
        best.country
      );
      const coords = {
        lat: best.latitude,
        lon: best.longitude,
        name: best.name,
      };
      setTripCoords(coords);
      setTripForecasts(daily);
      return { coords, forecasts: daily };
    } catch {
      setTripWeatherError(
        'Nie udało się pobrać prognozy Open-Meteo (brak sieci lub błąd API).'
      );
      return null;
    } finally {
      setTripWeatherLoading(false);
    }
  };

  const tripRangeForecasts = useMemo(() => {
    if (!tripDateFrom || !tripDateTo) return [];
    return tripForecasts.filter(
      (f) => f.date >= tripDateFrom && f.date <= tripDateTo
    );
  }, [tripForecasts, tripDateFrom, tripDateTo]);

  const handleSaveTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPlotIds.length === 0 || !tripLocation.trim()) return;
    const proj = projects.find((p) => p.id === tripProjectId);
    if (!proj) return;

    let coords = tripCoords;
    let allForecasts = tripForecasts;

    if (
      !coords ||
      coords.name.toLowerCase() !== tripLocation.trim().toLowerCase()
    ) {
      const fetched = await handleFetchTripWeather();
      if (fetched) {
        coords = fetched.coords;
        allForecasts = fetched.forecasts;
      }
    }

    const localityName = coords?.name || tripLocation.trim();
    if (allForecasts.length > 0) {
      setForecastsByLocality((prev) => ({
        ...prev,
        [localityName]: allForecasts,
      }));
    }

    await onCreateTrip({
      projectId: proj.id,
      locality: localityName,
      dateFrom: tripDateFrom,
      dateTo: tripDateTo >= tripDateFrom ? tripDateTo : tripDateFrom,
      plotIds: selectedPlotIds,
    });

    setSelectedPlotIds([]);
    setTripNotes('');
  };

  // Budowa siatki kalendarza miesięcznego (poniedziałek -> niedziela)
  const calendarDays = useMemo(() => {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    // Poniedziałek = 0 ... Niedziela = 6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const days: Array<{ dateStr: string; dayNum: number; inMonth: boolean }> =
      [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      days.push({
        dateStr: formatDateYMD(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }
    for (let dNum = 1; dNum <= lastDay.getDate(); dNum++) {
      const d = new Date(year, month, dNum);
      days.push({
        dateStr: formatDateYMD(d),
        dayNum: dNum,
        inMonth: true,
      });
    }
    while (days.length % 7 !== 0) {
      const nextIdx = days.length - startOffset - lastDay.getDate() + 1;
      const d = new Date(year, month + 1, nextIdx);
      days.push({
        dateStr: formatDateYMD(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }
    return days;
  }, [calendarDate]);

  return (
    <div className="space-y-5">
      {/* Górny rząd: Widget Pogody + Kreator Nowego Wyjazdu */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* a) Widget Aktualna pogoda i szybkie sprawdzenie miejscowości */}
        <div className="xl:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <CloudSun className="w-4 h-4 text-amber-500" />
                Pogoda w terenie (Open-Meteo)
              </h2>
              <span className="text-[11px] text-slate-400 font-medium">
                Live • Bez klucza API
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleQuickWeatherCheck();
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={weatherQuery}
                  onChange={(e) => setWeatherQuery(e.target.value)}
                  placeholder="Wpisz miejscowość (np. Karpacz)..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <button
                type="submit"
                disabled={weatherLoading}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                {weatherLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Sprawdź
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {['Karpacz', 'Jelenia Góra', 'Lwówek Śląski', 'Bielanka'].map(
                (city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => {
                      setWeatherQuery(city);
                      handleQuickWeatherCheck(city);
                    }}
                    className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 transition"
                  >
                    {city}
                  </button>
                )
              )}
            </div>

            {/* Kolejność trasy w kreatorze */}
            {selectedPlotIds.length > 0 && (
              <div className="border border-indigo-200/80 rounded-xl p-3 bg-indigo-50/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5 text-indigo-600" />
                    Kolejność trasy ({selectedPlotIds.length} pkt)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedPlotIds.length < 2 || optimizingWizard}
                      onClick={() =>
                        optimizePlotOrder(
                          selectedPlotIds,
                          tripLocation,
                          'wizard'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {optimizingWizard ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Navigation className="w-3 h-3" />
                      )}
                      Optymalizuj kolejność trasy
                    </button>
                    <a
                      href={buildGoogleMapsDirectionsUrl(
                        selectedPlotIds,
                        plots,
                        plotCoordsMap,
                        tripLocation || defaultWeatherCity
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Otwórz trasę w Google Maps
                    </a>
                  </div>
                </div>

                {routeInfoMsg && (
                  <p className="text-[11px] text-indigo-800 font-medium">
                    {routeInfoMsg}
                  </p>
                )}

                <div className="space-y-1 max-h-32 overflow-y-auto crm-scroll pr-1">
                  {selectedPlotIds.map((pid, idx) => {
                    const pl = plots.find((p) => p.id === pid);
                    return (
                      <div
                        key={pid}
                        className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <span className="font-semibold text-slate-800 truncate">
                          {idx + 1}. Dz. {pl?.number || pid}
                          {pl?.teryt ? (
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                              {pl.teryt}
                            </span>
                          ) : null}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, -1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń wyżej"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedPlotIds.length - 1}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, 1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń niżej"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {weatherError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                {weatherError}
              </div>
            )}

            {currentWeather && !weatherError && (
              <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-indigo-200 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {currentWeather.locationName}
                      {currentWeather.country ? `, ${currentWeather.country}` : ''}
                    </p>
                    <p className="text-3xl font-extrabold mt-1">
                      {currentWeather.temperature}°C
                    </p>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {mapWmoCode(currentWeather.weatherCode).label}
                    </p>
                  </div>
                  <div className="text-right space-y-2">
                    <WeatherIcon
                      iconKey={mapWmoCode(currentWeather.weatherCode).iconKey}
                      className="w-10 h-10 ml-auto"
                    />
                    <p className="text-xs text-slate-300 flex items-center justify-end gap-1">
                      <Wind className="w-3.5 h-3.5" />
                      {currentWeather.windSpeed} km/h
                    </p>
                  </div>
                </div>

                {quickDaily.length > 0 && (
                  <div className="grid grid-cols-7 gap-1 pt-2 border-t border-white/10 text-center">
                    {quickDaily.map((d) => {
                      const info = mapWmoCode(d.weatherCode);
                      return (
                        <div
                          key={d.date}
                          className="p-1.5 rounded-lg bg-white/5 flex flex-col items-center gap-1"
                          title={`${d.date}: ${info.label}, opady ${d.precipitation} mm`}
                        >
                          <span className="text-[10px] text-slate-300">
                            {d.date.slice(5)}
                          </span>
                          <WeatherIcon iconKey={info.iconKey} className="w-3.5 h-3.5" />
                          <span className="text-[11px] font-bold">
                            {d.tempMax}°
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* b) Kreator nowego wyjazdu */}
        {canCreateTrip ? (
          <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-indigo-600" />
              Kreator nowego wyjazdu w teren
            </h2>
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">
              Liczba działek w teren: {selectedPlotIds.length}
            </span>
          </div>

          <form onSubmit={handleSaveTrip} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Projekt / Obręb
                </label>
                <select
                  value={tripProjectId}
                  onChange={(e) => setTripProjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.precinct})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Miejscowość docelowa
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    value={tripLocation}
                    onChange={(e) => setTripLocation(e.target.value)}
                    placeholder="np. Karpacz"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleFetchTripWeather}
                    disabled={tripWeatherLoading}
                    className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold shrink-0 inline-flex items-center gap-1"
                  >
                    {tripWeatherLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudSun className="w-3.5 h-3.5" />
                    )}
                    Pogoda
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Data od
                </label>
                <input
                  type="date"
                  required
                  value={tripDateFrom}
                  onChange={(e) => setTripDateFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Data do
                </label>
                <input
                  type="date"
                  required
                  value={tripDateTo}
                  onChange={(e) => setTripDateTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Cel / Uwagi
                </label>
                <input
                  type="text"
                  value={tripNotes}
                  onChange={(e) => setTripNotes(e.target.value)}
                  placeholder="np. Podpisy właścicieli"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>

            {/* Wybór działek z projektu */}
            <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  Wybierz działki do objazdu ({projectPlotsForWizard.length}{' '}
                  dostępnych)
                </span>
                {projectPlotsForWizard.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allIds = projectPlotsForWizard.map((p) => p.id);
                      setSelectedPlotIds(
                        selectedPlotIds.length === allIds.length ? [] : allIds
                      );
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    {selectedPlotIds.length === projectPlotsForWizard.length
                      ? 'Odznacz wszystkie'
                      : 'Zaznacz wszystkie'}
                  </button>
                )}
              </div>

              {projectPlotsForWizard.length === 0 ? (
                <p className="text-xs text-slate-400 italic">
                  Brak dostępnych działek (wymagany status: W biurze, W terenie, Poczta lub Po stronie Projektanta).
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-28 overflow-y-auto">
                  {projectPlotsForWizard.map((p) => {
                    const checked = selectedPlotIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                          checked
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedPlotIds((prev) =>
                              prev.includes(p.id)
                                ? prev.filter((id) => id !== p.id)
                                : [...prev, p.id]
                            )
                          }
                          className="rounded border-slate-300"
                        />
                        <span className="truncate">
                          Dz. {p.number} ({p.status})
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Kolejność trasy w kreatorze */}
            {selectedPlotIds.length > 0 && (
              <div className="border border-indigo-200/80 rounded-xl p-3 bg-indigo-50/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5 text-indigo-600" />
                    Kolejność trasy ({selectedPlotIds.length} pkt)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedPlotIds.length < 2 || optimizingWizard}
                      onClick={() =>
                        optimizePlotOrder(
                          selectedPlotIds,
                          tripLocation,
                          'wizard'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {optimizingWizard ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Navigation className="w-3 h-3" />
                      )}
                      Optymalizuj kolejność trasy
                    </button>
                    <a
                      href={buildGoogleMapsDirectionsUrl(
                        selectedPlotIds,
                        plots,
                        plotCoordsMap,
                        tripLocation || defaultWeatherCity
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Otwórz trasę w Google Maps
                    </a>
                  </div>
                </div>

                {routeInfoMsg && (
                  <p className="text-[11px] text-indigo-800 font-medium">
                    {routeInfoMsg}
                  </p>
                )}

                <div className="space-y-1 max-h-32 overflow-y-auto crm-scroll pr-1">
                  {selectedPlotIds.map((pid, idx) => {
                    const pl = plots.find((p) => p.id === pid);
                    return (
                      <div
                        key={pid}
                        className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <span className="font-semibold text-slate-800 truncate">
                          {idx + 1}. Dz. {pl?.number || pid}
                          {pl?.teryt ? (
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                              {pl.teryt}
                            </span>
                          ) : null}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, -1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń wyżej"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedPlotIds.length - 1}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, 1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń niżej"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tripWeatherError && (
              <p className="text-xs text-rose-600 font-medium">
                {tripWeatherError}
              </p>
            )}

            {/* Podgląd prognozy na wybrane dni wyjazdu */}
            {tripRangeForecasts.length > 0 && (
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
                <p className="text-[11px] font-bold text-indigo-900">
                  Podgląd prognozy na wybrane dni ({tripLocation}):
                </p>
                <div className="flex flex-wrap gap-2">
                  {tripRangeForecasts.map((f) => {
                    const info = mapWmoCode(f.weatherCode);
                    return (
                      <div
                        key={f.date}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-indigo-100 text-xs flex items-center gap-2"
                      >
                        <span className="font-semibold text-slate-700">
                          {f.date.slice(5)}
                        </span>
                        <WeatherIcon iconKey={info.iconKey} className="w-3.5 h-3.5" />
                        <span className="font-bold text-slate-900">
                          {f.tempMax}°/{f.tempMin}°
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {info.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={selectedPlotIds.length === 0 || tripWeatherLoading}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Zapisz wyjazd ({selectedPlotIds.length} dz.)
              </button>
            </div>
          </form>
        </div>
        ) : (
          <div className="xl:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-soft flex flex-col justify-center">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-indigo-600" />
              Podgląd harmonogramu wyjazdów
            </h2>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              Planowanie nowych wyjazdów terenowych jest dostępne dla biura PMO,
              Asystentów, Pracowników Terenowych oraz Admina IT. Możesz przeglądać
              kalendarz i szczegóły zaplanowanych wizyt poniżej.
            </p>
          </div>
        )}
      </div>

      {/* Dolny rząd: Kalendarz miesięczny + Lista / Szczegóły wyjazdu */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* c1) Kalendarz miesięczny */}
        <div className="xl:col-span-8 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-extrabold text-slate-900">
              Kalendarz wyjazdów —{' '}
              {MONTH_NAMES_PL[calendarDate.getMonth()]}{' '}
              {calendarDate.getFullYear()}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCalendarDate(
                    new Date(
                      calendarDate.getFullYear(),
                      calendarDate.getMonth() - 1,
                      1
                    )
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCalendarDate(new Date())}
                className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold"
              >
                Dziś
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalendarDate(
                    new Date(
                      calendarDate.getFullYear(),
                      calendarDate.getMonth() + 1,
                      1
                    )
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 mb-1.5">
            {['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((day) => {
              const dayTrips = trips.filter((t) => {
                const from = t.dateFrom.slice(0, 10);
                const to = t.dateTo.slice(0, 10);
                return day.dateStr >= from && day.dateStr <= to;
              });
              const isToday = day.dateStr === formatDateYMD(new Date());

              return (
                <div
                  key={day.dateStr}
                  className={`min-h-[92px] p-1.5 rounded-xl border text-left flex flex-col gap-1 transition ${
                    !day.inMonth
                      ? 'bg-slate-50/50 border-slate-100 text-slate-300'
                      : isToday
                      ? 'bg-indigo-50/40 border-indigo-300'
                      : 'bg-white border-slate-200/80'
                  }`}
                >
                  <span
                    className={`text-[11px] font-bold ${
                      isToday ? 'text-indigo-700' : ''
                    }`}
                  >
                    {day.dayNum}
                  </span>

                  {dayTrips.map((trip) => {
                    const forecast = (
                      forecastsByLocality[trip.locality] || []
                    ).find((f) => f.date === day.dateStr);
                    const weatherInfo = forecast
                      ? mapWmoCode(forecast.weatherCode)
                      : null;

                    return (
                      <button
                        key={trip.id}
                        type="button"
                        onClick={() => setSelectedTrip(trip)}
                        className={`w-full text-left p-1 rounded-lg text-[10px] leading-tight transition border ${
                          selectedTrip?.id === trip.id
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border-indigo-200'
                        }`}
                      >
                        <p className="font-bold truncate">{trip.locality}</p>
                        <p className="truncate opacity-85">
                          {getProjectName(trip.projectId)}
                        </p>
                        <div className="flex items-center justify-between mt-0.5 font-semibold">
                          <span>{trip.plotIds.length} dz.</span>
                          {forecast && weatherInfo && (
                            <span className="inline-flex items-center gap-0.5">
                              <WeatherIcon
                                iconKey={weatherInfo.iconKey}
                                className="w-3 h-3"
                              />
                              {forecast.tempMax}°C
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* c2) Lista wyjazdów i podgląd szczegółów */}
        <div className="xl:col-span-4 space-y-4">
          {selectedTrip && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                    Szczegóły wyjazdu
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 mt-1">
                    {selectedTrip.locality} (
                    {selectedTrip.dateFrom.slice(0, 10)} →{' '}
                    {selectedTrip.dateTo.slice(0, 10)})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Projekt:{' '}
                    <strong>{getProjectName(selectedTrip.projectId)}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTrip(null)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    Działki i kolejność trasy ({detailPlotOrder.length})
                  </p>
                  {detailPlotOrder.length >= 2 && (
                    <button
                      type="button"
                      disabled={optimizingDetail}
                      onClick={() =>
                        optimizePlotOrder(
                          detailPlotOrder,
                          selectedTrip.locality,
                          'detail'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {optimizingDetail ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Navigation className="w-3 h-3" />
                      )}
                      Optymalizuj kolejność trasy
                    </button>
                  )}
                </div>

                {routeInfoMsg && (
                  <p className="text-[11px] text-indigo-700 font-medium">
                    {routeInfoMsg}
                  </p>
                )}

                <div className="space-y-1 max-h-40 overflow-y-auto crm-scroll pr-1">
                  {detailPlotOrder.map((pid, idx) => {
                    const pl = plots.find((p) => p.id === pid);
                    return (
                      <div
                        key={pid}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-semibold text-slate-800 truncate">
                          {idx + 1}. Dz. {pl?.number || pid}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setDetailPlotOrder((prev) =>
                                moveItemInOrder(prev, idx, -1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 text-slate-600"
                            title="Przesuń wyżej"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === detailPlotOrder.length - 1}
                            onClick={() =>
                              setDetailPlotOrder((prev) =>
                                moveItemInOrder(prev, idx, 1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 text-slate-600"
                            title="Przesuń niżej"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {detailPlotOrder.length > 0 && (
                  <a
                    href={buildGoogleMapsDirectionsUrl(
                      detailPlotOrder,
                      plots,
                      plotCoordsMap,
                      selectedTrip.locality
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Otwórz trasę w Google Maps
                  </a>
                )}
              </div>

              {(forecastsByLocality[selectedTrip.locality] || []).filter(
                (f) =>
                  f.date >= selectedTrip.dateFrom.slice(0, 10) &&
                  f.date <= selectedTrip.dateTo.slice(0, 10)
              ).length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">
                    Prognoza na dni wyjazdu
                  </p>
                  <div className="space-y-1.5">
                    {(forecastsByLocality[selectedTrip.locality] || [])
                      .filter(
                        (f) =>
                          f.date >= selectedTrip.dateFrom.slice(0, 10) &&
                          f.date <= selectedTrip.dateTo.slice(0, 10)
                      )
                      .map((f) => {
                        const info = mapWmoCode(f.weatherCode);
                        return (
                          <div
                            key={f.date}
                            className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                          >
                            <span className="font-semibold text-slate-700">
                              {f.date}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-slate-800">
                              <WeatherIcon iconKey={info.iconKey} />
                              {info.label},{' '}
                              <strong>
                                {f.tempMax}°C / {f.tempMin}°C
                              </strong>
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {canDeleteTrip && (
                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteTrip(selectedTrip.id);
                      setSelectedTrip(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Usuń wyjazd
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Lista wszystkich zaplanowanych wyjazdów */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
            <h3 className="text-xs font-bold uppercase text-slate-500">
              Zaplanowane wyjazdy ({trips.length})
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {trips.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTrip(t)}
                  className={`w-full text-left p-3 rounded-xl border transition ${
                    selectedTrip?.id === t.id
                      ? 'bg-indigo-50 border-indigo-300'
                      : 'bg-slate-50/70 hover:bg-slate-100 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                    <span>{t.locality}</span>
                    <span className="text-indigo-700">
                      {t.plotIds.length} dz.
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {getProjectName(t.projectId)} • {t.dateFrom.slice(0, 10)} →{' '}
                    {t.dateTo.slice(0, 10)}
                  </p>
                </button>
              ))}
              {trips.length === 0 && (
                <p className="text-xs text-slate-400 italic">
                  Brak zaplanowanych wyjazdów.
                </p>
              )}
            </div>

            {/* Kolejność trasy w kreatorze */}
            {selectedPlotIds.length > 0 && (
              <div className="border border-indigo-200/80 rounded-xl p-3 bg-indigo-50/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Route className="w-3.5 h-3.5 text-indigo-600" />
                    Kolejność trasy ({selectedPlotIds.length} pkt)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedPlotIds.length < 2 || optimizingWizard}
                      onClick={() =>
                        optimizePlotOrder(
                          selectedPlotIds,
                          tripLocation,
                          'wizard'
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      {optimizingWizard ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Navigation className="w-3 h-3" />
                      )}
                      Optymalizuj kolejność trasy
                    </button>
                    <a
                      href={buildGoogleMapsDirectionsUrl(
                        selectedPlotIds,
                        plots,
                        plotCoordsMap,
                        tripLocation || defaultWeatherCity
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Otwórz trasę w Google Maps
                    </a>
                  </div>
                </div>

                {routeInfoMsg && (
                  <p className="text-[11px] text-indigo-800 font-medium">
                    {routeInfoMsg}
                  </p>
                )}

                <div className="space-y-1 max-h-32 overflow-y-auto crm-scroll pr-1">
                  {selectedPlotIds.map((pid, idx) => {
                    const pl = plots.find((p) => p.id === pid);
                    return (
                      <div
                        key={pid}
                        className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs"
                      >
                        <span className="font-semibold text-slate-800 truncate">
                          {idx + 1}. Dz. {pl?.number || pid}
                          {pl?.teryt ? (
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400">
                              {pl.teryt}
                            </span>
                          ) : null}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, -1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń wyżej"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedPlotIds.length - 1}
                            onClick={() =>
                              setSelectedPlotIds((prev) =>
                                moveItemInOrder(prev, idx, 1)
                              )
                            }
                            className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                            title="Przesuń niżej"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
