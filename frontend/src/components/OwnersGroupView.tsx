import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MapPin,
  Phone,
  Search,
  Users,
} from 'lucide-react';
import { Plot, PlotStatus, Project } from '../types/crm';
import {
  isPositiveConsent,
  sanitizePhoneForTel,
} from '../utils/crmHelpers';

interface OwnersGroupViewProps {
  activeProject: Project;
  projectPlots: Plot[];
  onOpenPlot: (plotId: string) => void;
}

interface OwnerGroup {
  key: string;
  name: string;
  phone: string;
  entries: Array<{
    plot: Plot;
    share: string;
    ownerStatus: PlotStatus;
  }>;
  consentedCount: number;
}

export const OwnersGroupView: React.FC<OwnersGroupViewProps> = ({
  activeProject,
  projectPlots,
  onOpenPlot,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pending' | 'complete'>(
    'all'
  );

  const ownerGroups = useMemo<OwnerGroup[]>(() => {
    const map = new Map<string, OwnerGroup>();

    for (const plot of projectPlots) {
      for (const owner of plot.owners) {
        const normName = owner.name.trim().toLowerCase();
        const normPhone = owner.phone.replace(/\s+/g, '').trim();
        const key = `${normName}::${normPhone}`;

        let group = map.get(key);
        if (!group) {
          group = {
            key,
            name: owner.name.trim(),
            phone: owner.phone.trim(),
            entries: [],
            consentedCount: 0,
          };
          map.set(key, group);
        }

        group.entries.push({
          plot,
          share: owner.share,
          ownerStatus: owner.status,
        });
        if (isPositiveConsent(owner.status)) {
          group.consentedCount++;
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name, 'pl')
    );
  }, [projectPlots]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ownerGroups.filter((g) => {
      if (filterMode === 'pending' && g.consentedCount >= g.entries.length) {
        return false;
      }
      if (filterMode === 'complete' && g.consentedCount < g.entries.length) {
        return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.phone.toLowerCase().includes(q) ||
        g.entries.some((e) => e.plot.number.toLowerCase().includes(q))
      );
    });
  }, [ownerGroups, search, filterMode]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-soft flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 font-display flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            Właściciele — {activeProject.name}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Grupowanie działek po właścicielu i numerze telefonu ({ownerGroups.length}{' '}
            unikalnych właścicieli w projekcie).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Szukaj właściciela, tel., działki..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <select
            value={filterMode}
            onChange={(e) =>
              setFilterMode(e.target.value as 'all' | 'pending' | 'complete')
            }
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="all">Wszyscy ({ownerGroups.length})</option>
            <option value="pending">Wymagają zgody</option>
            <option value="complete">Komplet zgód</option>
          </select>
        </div>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-center text-xs text-slate-500 shadow-soft">
          Brak właścicieli pasujących do kryteriów wyszukiwania.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredGroups.map((group) => {
            const total = group.entries.length;
            const percent = total > 0 ? Math.round((group.consentedCount / total) * 100) : 0;
            const allDone = group.consentedCount === total;

            return (
              <div
                key={group.key}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-soft flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {group.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Działek: <strong className="text-slate-900">{total}</strong> •{' '}
                        Zgody:{' '}
                        <strong
                          className={
                            allDone ? 'text-emerald-700' : 'text-indigo-700'
                          }
                        >
                          {group.consentedCount}/{total} ({percent}%)
                        </strong>
                      </p>
                    </div>
                    {group.phone && (
                      <a
                        href={`tel:${sanitizePhoneForTel(group.phone)}`}
                        className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition"
                        title={`Zadzwoń: ${group.phone}`}
                      >
                        <Phone className="w-3 h-3" />
                        {group.phone}
                      </a>
                    )}
                  </div>

                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        allDone ? 'bg-emerald-500' : 'bg-indigo-500'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  <div className="space-y-1.5 max-h-44 overflow-y-auto crm-scroll pr-1">
                    {group.entries.map(({ plot, share, ownerStatus }) => (
                      <button
                        key={`${group.key}-${plot.id}`}
                        type="button"
                        onClick={() => onOpenPlot(plot.id)}
                        className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200 hover:border-indigo-200 flex items-center justify-between gap-2 transition group"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="text-xs font-bold text-slate-900">
                              Dz. {plot.number}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              (udział: {share})
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate pl-4">
                            Status właściciela: {ownerStatus}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isPositiveConsent(ownerStatus) && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                          <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
