import React, { useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { TrashedPlot } from '../types/crm';
import { formatShortDate } from '../utils/crmHelpers';

interface TrashViewProps {
  plots: TrashedPlot[];
  onRestore: (plotId: string) => Promise<void>;
  onPermanentDelete: (plotId: string) => Promise<void>;
}

export const TrashView: React.FC<TrashViewProps> = ({
  plots,
  onRestore,
  onPermanentDelete,
}) => {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plots;
    return plots.filter(
      (p) =>
        p.number.toLowerCase().includes(q) ||
        p.teryt.toLowerCase().includes(q) ||
        p.project.name.toLowerCase().includes(q) ||
        p.project.precinct.toLowerCase().includes(q) ||
        (p.deletedByName || '').toLowerCase().includes(q)
    );
  }, [plots, search]);

  const handleRestore = async (id: string) => {
    setBusyId(id);
    try {
      await onRestore(id);
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = async (plot: TrashedPlot) => {
    if (
      !window.confirm(
        `Czy na pewno chcesz TRWALE usunąć działkę ${plot.number} (${plot.project.name})? Tej operacji nie można cofnąć.`
      )
    ) {
      return;
    }
    setBusyId(plot.id);
    try {
      await onPermanentDelete(plot.id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-soft flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Kosz usuniętych działek (30 dni)
            </h2>
            <p className="text-xs text-slate-500">
              Widoczny wyłącznie dla Admina IT i Specjalisty ds. PMO. Po 30
              dniach działki są usuwane automatycznie.
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj po działce, projekcie lub osobie..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Trash2 className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">Kosz jest pusty</p>
            <p className="text-xs text-slate-500">
              Usunięte działki trafią tutaj na 30 dni z możliwością
              przywrócenia.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 text-[11px] uppercase tracking-wider text-slate-500 font-bold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Działka</th>
                  <th className="px-4 py-3">Projekt / Obręb</th>
                  <th className="px-4 py-3">Status przed usunięciem</th>
                  <th className="px-4 py-3">Usunięto</th>
                  <th className="px-4 py-3">Pozostało</th>
                  <th className="px-4 py-3 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((plot) => (
                  <tr key={plot.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">
                        Dz. {plot.number}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {plot.teryt || 'brak TERYT'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">
                        {plot.project.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {plot.project.precinct} • Właścicieli:{' '}
                        {plot.owners.length}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px]">
                        {plot.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{formatShortDate(plot.deletedAt)}</div>
                      {plot.deletedByName && (
                        <div className="text-[11px] text-slate-400">
                          przez: {plot.deletedByName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          plot.daysLeft <= 5
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {plot.daysLeft} dni
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === plot.id}
                          onClick={() => handleRestore(plot.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Przywróć
                        </button>
                        <button
                          type="button"
                          disabled={busyId === plot.id}
                          onClick={() => handlePermanentDelete(plot)}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 font-semibold inline-flex items-center gap-1 transition"
                          title="Usuń trwale"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
