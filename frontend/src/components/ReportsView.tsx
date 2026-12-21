import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileBarChart2,
  Filter,
  MapPin,
  Navigation,
  XCircle,
} from 'lucide-react';
import { Plot, PlotStatus, Project, Trip } from '../types/crm';
import {
  formatShortDate,
  isPositiveConsent,
  POSITIVE_CONSENT_STATUSES,
  sanitizeCSVCell,
  triggerBlobDownload,
} from '../utils/crmHelpers';

interface ReportsViewProps {
  projects: Project[];
  plots: Plot[];
  trips: Trip[];
  csvSeparator?: string;
  onOpenPlot?: (projectId: string, plotId: string) => void;
}

type PresetKey =
  | 'today'
  | 'yesterday'
  | 'thisWeek'
  | 'last7'
  | 'thisMonth'
  | 'custom';

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPresetRange(preset: Exclude<PresetKey, 'custom'>): {
  from: string;
  to: string;
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (preset === 'today') {
    const s = toLocalYmd(today);
    return { from: s, to: s };
  }
  if (preset === 'yesterday') {
    const yest = new Date(today);
    yest.setDate(yest.getDate() - 1);
    const s = toLocalYmd(yest);
    return { from: s, to: s };
  }
  if (preset === 'thisWeek') {
    const day = today.getDay(); // 0 = Sun, 1 = Mon
    const diffToMon = day === 0 ? -6 : 1 - day;
    const mon = new Date(today);
    mon.setDate(today.getDate() + diffToMon);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return { from: toLocalYmd(mon), to: toLocalYmd(sun) };
  }
  if (preset === 'last7') {
    const start = new Date(today);
    start.setDate(today.getDate() - 6);
    return { from: toLocalYmd(start), to: toLocalYmd(today) };
  }
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  return { from: toLocalYmd(monthStart), to: toLocalYmd(today) };
}

function parseYmdStart(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
}

function parseYmdEnd(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime();
}

const CONSENT_BADGE_CLASS: Record<string, string> = {
  Zgoda: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  'Zgoda Ustna': 'bg-teal-100 text-teal-800 border-teal-200',
  'Zgoda warunkowa': 'bg-lime-100 text-lime-800 border-lime-200',
  'Ośw. C': 'bg-sky-100 text-sky-800 border-sky-200',
  Odmowa: 'bg-rose-100 text-rose-800 border-rose-200',
};

const CONSENT_BAR_CLASS: Record<string, string> = {
  Zgoda: 'bg-emerald-500',
  'Zgoda Ustna': 'bg-teal-500',
  'Zgoda warunkowa': 'bg-lime-500',
  'Ośw. C': 'bg-sky-500',
};

export const ReportsView: React.FC<ReportsViewProps> = ({
  projects,
  plots,
  trips,
  csvSeparator = ';',
  onOpenPlot,
}) => {
  const initialRange = useMemo(() => getPresetRange('thisWeek'), []);
  const [preset, setPreset] = useState<PresetKey>('thisWeek');
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [detailFilter, setDetailFilter] = useState<
    'all' | 'consents' | 'visited'
  >('all');

  const applyPreset = (next: Exclude<PresetKey, 'custom'>) => {
    const r = getPresetRange(next);
    setPreset(next);
    setDateFrom(r.from);
    setDateTo(r.to);
  };

  const rangeBounds = useMemo(() => {
    const safeFrom = dateFrom <= dateTo ? dateFrom : dateTo;
    const safeTo = dateFrom <= dateTo ? dateTo : dateFrom;
    return {
      fromYmd: safeFrom,
      toYmd: safeTo,
      startMs: parseYmdStart(safeFrom),
      endMs: parseYmdEnd(safeTo),
    };
  }, [dateFrom, dateTo]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const report = useMemo(() => {
    const { startMs, endMs } = rangeBounds;
    const scopedPlots =
      projectFilter === 'ALL'
        ? plots
        : plots.filter((p) => p.projectId === projectFilter);
    const scopedTrips =
      projectFilter === 'ALL'
        ? trips
        : trips.filter((t) => t.projectId === projectFilter);

    const consentPlots: Plot[] = [];
    const refusalPlots: Plot[] = [];
    const visitedByNoteIds = new Set<string>();
    const visitedByTripIds = new Set<string>();
    let visitNotesCount = 0;

    for (const plot of scopedPlots) {
      const statusMs = new Date(plot.statusChangedAt).getTime();
      if (statusMs >= startMs && statusMs <= endMs) {
        if (isPositiveConsent(plot.status)) {
          consentPlots.push(plot);
        } else if (plot.status === 'Odmowa') {
          refusalPlots.push(plot);
        }
      }

      const notesInPeriod = plot.notes.filter((n) => {
        if (n.type !== 'WIZYTA') return false;
        const t = new Date(n.createdAt).getTime();
        return t >= startMs && t <= endMs;
      });
      if (notesInPeriod.length > 0) {
        visitedByNoteIds.add(plot.id);
        visitNotesCount += notesInPeriod.length;
      }
    }

    const scopedPlotIdSet = new Set(scopedPlots.map((p) => p.id));
    let overlappingTripsCount = 0;
    for (const trip of scopedTrips) {
      const tripStart = new Date(trip.dateFrom).getTime();
      const tripEnd = new Date(trip.dateTo).getTime();
      if (tripEnd >= startMs && tripStart <= endMs) {
        overlappingTripsCount++;
        for (const pid of trip.plotIds || []) {
          if (scopedPlotIdSet.has(pid)) {
            visitedByTripIds.add(pid);
          }
        }
      }
    }

    const visitedPlotIds = new Set<string>([
      ...visitedByNoteIds,
      ...visitedByTripIds,
    ]);

    const consentBreakdown = POSITIVE_CONSENT_STATUSES.map((status) => {
      const count = consentPlots.filter((p) => p.status === status).length;
      const pct =
        consentPlots.length > 0
          ? Math.round((count / consentPlots.length) * 100)
          : 0;
      return { status, count, pct };
    });

    const visibleProjects =
      projectFilter === 'ALL'
        ? projects
        : projects.filter((p) => p.id === projectFilter);

    const byProject = visibleProjects.map((proj) => {
      const pConsents = consentPlots.filter((p) => p.projectId === proj.id);
      const pRefusals = refusalPlots.filter((p) => p.projectId === proj.id);
      const pVisited = scopedPlots.filter(
        (p) => p.projectId === proj.id && visitedPlotIds.has(p.id)
      ).length;

      const countsByType: Record<PlotStatus, number> = {
        Zgoda: 0,
        'Zgoda Ustna': 0,
        'Zgoda warunkowa': 0,
        'Ośw. C': 0,
        'W biurze': 0,
        'W terenie': 0,
        Poczta: 0,
        'Po stronie Projektanta': 0,
        Odmowa: pRefusals.length,
      };
      for (const pl of pConsents) {
        countsByType[pl.status] = (countsByType[pl.status] || 0) + 1;
      }

      return {
        project: proj,
        visitedCount: pVisited,
        totalConsents: pConsents.length,
        refusalsCount: pRefusals.length,
        countsByType,
      };
    });

    const activityPlotIds = new Set<string>([
      ...consentPlots.map((p) => p.id),
      ...refusalPlots.map((p) => p.id),
      ...visitedPlotIds,
    ]);

    const detailRows = scopedPlots
      .filter((p) => {
        if (detailFilter === 'consents') {
          return consentPlots.some((c) => c.id === p.id);
        }
        if (detailFilter === 'visited') {
          return visitedPlotIds.has(p.id);
        }
        return activityPlotIds.has(p.id);
      })
      .map((p) => {
        const hadConsentInPeriod = consentPlots.some((c) => c.id === p.id);
        const hadRefusalInPeriod = refusalPlots.some((r) => r.id === p.id);
        const wasVisitedNote = visitedByNoteIds.has(p.id);
        const wasVisitedTrip = visitedByTripIds.has(p.id);
        return {
          plot: p,
          projectName: projectMap.get(p.projectId)?.name || '—',
          hadConsentInPeriod,
          hadRefusalInPeriod,
          wasVisitedNote,
          wasVisitedTrip,
        };
      })
      .sort((a, b) =>
        b.plot.statusChangedAt.localeCompare(a.plot.statusChangedAt)
      );

    return {
      totalConsents: consentPlots.length,
      totalRefusals: refusalPlots.length,
      visitedPlotsCount: visitedPlotIds.size,
      visitedByNoteCount: visitedByNoteIds.size,
      visitedByTripCount: visitedByTripIds.size,
      visitNotesCount,
      overlappingTripsCount,
      consentBreakdown,
      byProject,
      detailRows,
    };
  }, [
    rangeBounds,
    projectFilter,
    plots,
    trips,
    projects,
    detailFilter,
    projectMap,
  ]);

  const handleExportCsv = () => {
    const sep = csvSeparator || ';';
    const lines: string[] = [];
    lines.push(
      [
        'Okres od',
        'Okres do',
        'Projekt',
        'Odwiedzone działki',
        'Zgoda',
        'Zgoda Ustna',
        'Zgoda warunkowa',
        'Ośw. C',
        'Razem zgód',
        'Odmowy',
      ]
        .map(sanitizeCSVCell)
        .join(sep)
    );

    for (const row of report.byProject) {
      lines.push(
        [
          rangeBounds.fromYmd,
          rangeBounds.toYmd,
          row.project.name,
          row.visitedCount,
          row.countsByType.Zgoda,
          row.countsByType['Zgoda Ustna'],
          row.countsByType['Zgoda warunkowa'],
          row.countsByType['Ośw. C'],
          row.totalConsents,
          row.refusalsCount,
        ]
          .map(sanitizeCSVCell)
          .join(sep)
      );
    }

    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(
      blob,
      `raport-zgody-${rangeBounds.fromYmd}_${rangeBounds.toYmd}.csv`
    );
  };

  return (
    <div className="space-y-5">
      {/* Nagłówek i filtry zakresu dat */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-soft space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 font-display flex items-center gap-2">
              <FileBarChart2 className="w-5 h-5 text-indigo-600" />
              Raport okresowy — zgody i odwiedzone działki
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Wybierz pojedynczy dzień lub przedział dat (np. tydzień), aby
              sprawdzić liczbę pozyskanych zgód każdego rodzaju oraz liczbę
              odwiedzonych działek.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Download className="w-3.5 h-3.5" />
            Eksportuj raport (CSV)
          </button>
        </div>

        {/* Szybkie presety + wybór dat i projektu */}
        <div className="flex flex-wrap items-end gap-3 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'today', label: 'Dziś' },
                { key: 'yesterday', label: 'Wczoraj' },
                { key: 'thisWeek', label: 'Ten tydzień' },
                { key: 'last7', label: 'Ostatnie 7 dni' },
                { key: 'thisMonth', label: 'Ten miesiąc' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => applyPreset(btn.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  preset === btn.key
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <label className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              Od:
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setPreset('custom');
                  setDateFrom(e.target.value);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
              Do:
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setPreset('custom');
                  setDateTo(e.target.value);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
              >
                <option value="ALL">Wszystkie projekty</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      {/* Karty KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-white to-emerald-50/70 shadow-soft">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
            <span>Pozyskane zgody (łącznie)</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-3xl font-extrabold text-emerald-900 mt-1.5 tabular-nums font-display">
            {report.totalConsents}
          </p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">
            Zgoda, Ustna, Warunkowa i Ośw. C
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-orange-200 bg-gradient-to-br from-white to-orange-50/70 shadow-soft">
          <div className="flex items-center justify-between text-xs font-semibold text-orange-700">
            <span>Odwiedzone działki</span>
            <MapPin className="w-4 h-4" />
          </div>
          <p className="text-3xl font-extrabold text-orange-900 mt-1.5 tabular-nums font-display">
            {report.visitedPlotsCount}
          </p>
          <p className="text-[11px] text-orange-700/80 mt-0.5">
            Wizyty z terenu: {report.visitedByNoteCount} • Z objazdów:{' '}
            {report.visitedByTripCount}
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-indigo-200 bg-gradient-to-br from-white to-indigo-50/70 shadow-soft">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
            <span>Wpisy wizyt / wyjazdy</span>
            <Navigation className="w-4 h-4" />
          </div>
          <p className="text-3xl font-extrabold text-indigo-900 mt-1.5 tabular-nums font-display">
            {report.visitNotesCount}
          </p>
          <p className="text-[11px] text-indigo-700/80 mt-0.5">
            Objazdy w kalendarzu w tym czasie: {report.overlappingTripsCount}
          </p>
        </div>

        <div className="p-4 rounded-2xl border border-rose-200 bg-gradient-to-br from-white to-rose-50/70 shadow-soft">
          <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
            <span>Odmowy w okresie</span>
            <XCircle className="w-4 h-4" />
          </div>
          <p className="text-3xl font-extrabold text-rose-900 mt-1.5 tabular-nums font-display">
            {report.totalRefusals}
          </p>
          <p className="text-[11px] text-rose-700/80 mt-0.5">
            Status zmieniony na Odmowa
          </p>
        </div>
      </div>

      {/* Zgody wg rodzaju + Podsumowanie wg projektów */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3.5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Pozyskane zgody wg rodzaju
            </h3>
            <p className="text-xs text-slate-500">
              Zakres: {rangeBounds.fromYmd} — {rangeBounds.toYmd}
            </p>
          </div>

          <div className="space-y-2.5">
            {report.consentBreakdown.map((item) => (
              <div key={item.status} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {item.status}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      CONSENT_BAR_CLASS[item.status] || 'bg-emerald-500'
                    }`}
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            Zestawienie wg projektów
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Projekt</th>
                  <th className="py-2 px-2 font-semibold text-right">
                    Odwiedzone
                  </th>
                  <th className="py-2 px-2 font-semibold text-right">Zgoda</th>
                  <th className="py-2 px-2 font-semibold text-right">Ustna</th>
                  <th className="py-2 px-2 font-semibold text-right">Warunk.</th>
                  <th className="py-2 px-2 font-semibold text-right">Ośw. C</th>
                  <th className="py-2 px-2 font-semibold text-right">Razem</th>
                  <th className="py-2 pl-2 font-semibold text-right">Odmowy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byProject.map((row) => (
                  <tr key={row.project.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-bold text-slate-900">
                      {row.project.name}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-orange-700 tabular-nums">
                      {row.visitedCount}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {row.countsByType.Zgoda}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {row.countsByType['Zgoda Ustna']}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {row.countsByType['Zgoda warunkowa']}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {row.countsByType['Ośw. C']}
                    </td>
                    <td className="py-2.5 px-2 text-right font-extrabold text-emerald-700 tabular-nums">
                      {row.totalConsents}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-semibold text-rose-600 tabular-nums">
                      {row.refusalsCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Szczegółowa lista działek z wybranego okresu */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Działki z aktywnością w okresie ({report.detailRows.length})
            </h3>
            <p className="text-xs text-slate-500">
              Kliknij działkę, aby przejść bezpośrednio do jej karty.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'Wszystkie' },
                { key: 'consents', label: 'Tylko zgody' },
                { key: 'visited', label: 'Tylko odwiedzone' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setDetailFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  detailFilter === tab.key
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {report.detailRows.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            Brak pozyskanych zgód ani odnotowanych wizyt w wybranym zakresie dat.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Działka</th>
                  <th className="py-2 px-3 font-semibold">Projekt</th>
                  <th className="py-2 px-3 font-semibold">Status</th>
                  <th className="py-2 px-3 font-semibold">Zmiana statusu</th>
                  <th className="py-2 pl-3 font-semibold">Aktywność w okresie</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.detailRows.map((row) => (
                  <tr
                    key={row.plot.id}
                    onClick={() =>
                      onOpenPlot?.(row.plot.projectId, row.plot.id)
                    }
                    className={`hover:bg-indigo-50/50 ${
                      onOpenPlot ? 'cursor-pointer' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-bold text-slate-900">
                      Dz. {row.plot.number}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {row.projectName}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                          CONSENT_BADGE_CLASS[row.plot.status] ||
                          'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {row.plot.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 tabular-nums">
                      {formatShortDate(row.plot.statusChangedAt)}
                    </td>
                    <td className="py-2.5 pl-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.hadConsentInPeriod && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                            Pozyskana zgoda
                          </span>
                        )}
                        {row.hadRefusalInPeriod && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                            Odmowa
                          </span>
                        )}
                        {row.wasVisitedNote && (
                          <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-semibold">
                            Wizyta w terenie
                          </span>
                        )}
                        {row.wasVisitedTrip && (
                          <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-semibold">
                            Objazd w kalendarzu
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
