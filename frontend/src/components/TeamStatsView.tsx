import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquare,
  Navigation,
  Users,
} from 'lucide-react';
import {
  DEFAULT_ROLE_LABELS,
  Plot,
  PlotStatus,
  Project,
  RoleLabels,
  Trip,
} from '../types/crm';
import {
  ALL_PLOT_STATUSES,
  getPlotSlaAlerts,
  isPlotCompleted,
  SlaThresholds,
} from '../utils/crmHelpers';

interface TeamStatsViewProps {
  projects: Project[];
  plots: Plot[];
  trips: Trip[];
  slaThresholds: SlaThresholds;
  roleLabels?: RoleLabels;
}

const STATUS_BAR_COLOR: Record<PlotStatus, string> = {
  Zgoda: 'bg-emerald-500',
  'Zgoda Ustna': 'bg-teal-500',
  'Zgoda warunkowa': 'bg-lime-500',
  'Ośw. C': 'bg-sky-500',
  'W biurze': 'bg-indigo-500',
  'W terenie': 'bg-orange-500',
  Poczta: 'bg-blue-500',
  'Po stronie Projektanta': 'bg-violet-500',
  Odmowa: 'bg-rose-500',
};

export const TeamStatsView: React.FC<TeamStatsViewProps> = ({
  projects,
  plots,
  trips,
  slaThresholds,
  roleLabels,
}) => {
  const [showProjectsBreakdown, setShowProjectsBreakdown] = useState(false);
  const [expandedProjectIds, setExpandedProjectIds] = useState<
    Record<string, boolean>
  >({});

  const labels: RoleLabels = {
    ...DEFAULT_ROLE_LABELS,
    ...(roleLabels || {}),
  };
  const summary = useMemo(() => {
    const totalPlots = plots.length;
    const totalConsents = plots.filter((p) => isPlotCompleted(p.status)).length;
    const consentRate =
      totalPlots > 0 ? Math.round((totalConsents / totalPlots) * 100) : 0;

    // Rozkład statusów
    const statusCounts = ALL_PLOT_STATUSES.map((status) => {
      const count = plots.filter((p) => p.status === status).length;
      const pct = totalPlots > 0 ? Math.round((count / totalPlots) * 100) : 0;
      return { status, count, pct };
    });

    // Skuteczność wg projektów
    const byProject = projects.map((proj) => {
      const pPlots = plots.filter((p) => p.projectId === proj.id);
      const consents = pPlots.filter((p) => isPlotCompleted(p.status)).length;
      const pct =
        pPlots.length > 0 ? Math.round((consents / pPlots.length) * 100) : 0;
      const pTrips = trips.filter((t) => t.projectId === proj.id).length;
      const projectStatusCounts = ALL_PLOT_STATUSES.map((status) => {
        const count = pPlots.filter((p) => p.status === status).length;
        const statusPct =
          pPlots.length > 0 ? Math.round((count / pPlots.length) * 100) : 0;
        return { status, count, pct: statusPct };
      });
      return {
        project: proj,
        total: pPlots.length,
        consents,
        pct,
        tripsCount: pTrips,
        statusCounts: projectStatusCounts,
      };
    });

    // Skuteczność wg inwestorów
    const investorMap = new Map<
      string,
      { total: number; consents: number; projectsCount: number }
    >();
    for (const proj of projects) {
      const inv = proj.investor || 'Inny';
      const cur = investorMap.get(inv) || {
        total: 0,
        consents: 0,
        projectsCount: 0,
      };
      const pPlots = plots.filter((p) => p.projectId === proj.id);
      cur.projectsCount++;
      cur.total += pPlots.length;
      cur.consents += pPlots.filter((p) => isPlotCompleted(p.status)).length;
      investorMap.set(inv, cur);
    }
    const byInvestor = Array.from(investorMap.entries()).map(
      ([investor, data]) => ({
        investor,
        ...data,
        pct: data.total > 0 ? Math.round((data.consents / data.total) * 100) : 0,
      })
    );

    // Aktywność wg ról (notatki + zadania projektanta)
    let terenNotes = 0;
    let pmoNotes = 0;
    let asystentNotes = 0;
    let designerNotes = 0;
    let openDesignerTasks = 0;
    let resolvedDesignerTasks = 0;
    let fieldVisitsCount = 0;

    // Wąskie gardła SLA
    let mailOverdue = 0;
    let designerOverdue = 0;
    let fieldOverdue = 0;
    let totalPlotsWithSla = 0;

    for (const p of plots) {
      for (const n of p.notes) {
        if (n.type === 'WIZYTA') fieldVisitsCount++;
        if (n.authorRole === 'TEREN') terenNotes++;
        else if (n.authorRole === 'PMO' || n.authorRole === 'IT') pmoNotes++;
        else if (n.authorRole === 'ASYSTENT') asystentNotes++;
        else if (n.authorRole === 'PROJEKTANT') designerNotes++;
      }
      for (const t of p.designerTasks) {
        if (t.status === 'OPEN') openDesignerTasks++;
        else resolvedDesignerTasks++;
      }
      const alerts = getPlotSlaAlerts(p, slaThresholds);
      if (alerts.length > 0) totalPlotsWithSla++;
      for (const a of alerts) {
        if (a.code === 'MAIL_14D') mailOverdue++;
        if (a.code === 'DESIGNER_7D') designerOverdue++;
        if (a.code === 'PROGRESS_7D') fieldOverdue++;
      }
    }

    return {
      totalPlots,
      totalConsents,
      consentRate,
      statusCounts,
      byProject,
      byInvestor,
      terenNotes,
      pmoNotes,
      asystentNotes,
      designerNotes,
      openDesignerTasks,
      resolvedDesignerTasks,
      fieldVisitsCount,
      mailOverdue,
      designerOverdue,
      fieldOverdue,
      totalPlotsWithSla,
    };
  }, [projects, plots, trips, slaThresholds]);

  const maxRoleNotes = Math.max(
    1,
    summary.terenNotes,
    summary.pmoNotes,
    summary.asystentNotes,
    summary.designerNotes
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 font-display flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-indigo-600" />
            Statystyki skuteczności zespołu CRM-Zgody
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Przegląd postępów wszystkich projektów, inwestorów, aktywności ról i wąskich gardeł SLA.
          </p>
        </div>
      </div>

      {/* Główne KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-indigo-50/70 border border-indigo-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />
            Skuteczność zgód
          </p>
          <p className="text-2xl font-extrabold text-indigo-950 mt-1 font-display tabular-nums">
            {summary.consentRate}%
          </p>
          <p className="text-[11px] text-indigo-700 mt-0.5">
            {summary.totalConsents} z {summary.totalPlots} działek
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-emerald-50/70 border border-emerald-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-emerald-600" />
            Wyjazdy i wizyty
          </p>
          <p className="text-2xl font-extrabold text-emerald-950 mt-1 font-display tabular-nums">
            {trips.length} / {summary.fieldVisitsCount}
          </p>
          <p className="text-[11px] text-emerald-700 mt-0.5">
            Zaplanowane wyjazdy / wizyty terenowe
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-sky-50/70 border border-sky-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
            Zadania projektanta
          </p>
          <p className="text-2xl font-extrabold text-sky-950 mt-1 font-display tabular-nums">
            {summary.resolvedDesignerTasks}/
            {summary.openDesignerTasks + summary.resolvedDesignerTasks}
          </p>
          <p className="text-[11px] text-sky-700 mt-0.5">
            Otwartych: {summary.openDesignerTasks}
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-rose-50/70 border border-rose-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            Działki z alertem SLA
          </p>
          <p className="text-2xl font-extrabold text-rose-950 mt-1 font-display tabular-nums">
            {summary.totalPlotsWithSla}
          </p>
          <p className="text-[11px] text-rose-700 mt-0.5">
            Wymagają pilnej interwencji
          </p>
        </div>
      </div>

      {/* Rozkład statusów + Skuteczność wg inwestorów */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Rozkład statusów działek ({summary.totalPlots})
            </h3>
            {summary.byProject.length > 0 && (
              <button
                type="button"
                onClick={() => setShowProjectsBreakdown((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 transition"
              >
                {showProjectsBreakdown ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                {showProjectsBreakdown
                  ? 'Ukryj projekty'
                  : `Rozwiń wg projektów (${summary.byProject.length})`}
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            {summary.statusCounts.map((item) => (
              <div key={item.status} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {item.status}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      STATUS_BAR_COLOR[item.status]
                    }`}
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {showProjectsBreakdown && summary.byProject.length > 0 && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              {summary.byProject.map((projItem) => {
                const isExpanded = !!expandedProjectIds[projItem.project.id];
                return (
                  <div
                    key={projItem.project.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedProjectIds((prev) => ({
                          ...prev,
                          [projItem.project.id]: !isExpanded,
                        }))
                      }
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition"
                    >
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5 min-w-0 truncate">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                        )}
                        <span className="truncate">{projItem.project.name}</span>
                        <span className="text-[11px] font-normal text-slate-500 shrink-0">
                          ({projItem.project.precinct})
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-indigo-700 tabular-nums shrink-0">
                        {projItem.total} dz. • {projItem.pct}% ukończ.
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-slate-200/80 bg-white">
                        {projItem.statusCounts.map((st) => (
                          <div key={st.status} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-slate-700">
                                {st.status}
                              </span>
                              <span className="font-bold text-slate-900 tabular-nums">
                                {st.count} ({st.pct}%)
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  STATUS_BAR_COLOR[st.status]
                                }`}
                                style={{ width: `${st.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-600" />
            Skuteczność wg inwestorów
          </h3>
          <div className="space-y-3">
            {summary.byInvestor.map((inv) => (
              <div
                key={inv.investor}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">
                    {inv.investor}{' '}
                    <span className="font-normal text-slate-500">
                      ({inv.projectsCount} proj.)
                    </span>
                  </span>
                  <span className="font-bold text-indigo-700 tabular-nums">
                    {inv.consents}/{inv.total} ({inv.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-600"
                    style={{ width: `${inv.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <h3 className="text-sm font-bold text-slate-900 pt-2 flex items-center gap-2">
            <Clock className="w-4 h-4 text-rose-500" />
            Wąskie gardła SLA
          </h3>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-[11px] font-semibold text-amber-800">
                Poczta &gt;{slaThresholds.mailDays}d
              </p>
              <p className="text-lg font-extrabold text-amber-950 tabular-nums">
                {summary.mailOverdue}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-violet-50 border border-violet-200">
              <p className="text-[11px] font-semibold text-violet-800">
                Projektant &gt;{slaThresholds.designerDays}d
              </p>
              <p className="text-lg font-extrabold text-violet-950 tabular-nums">
                {summary.designerOverdue}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
              <p className="text-[11px] font-semibold text-rose-800">
                Brak postępu &gt;{slaThresholds.progressDays}d
              </p>
              <p className="text-lg font-extrabold text-rose-950 tabular-nums">
                {summary.fieldOverdue}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Skuteczność wg projektów + aktywność ról */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Postęp wg projektów
          </h3>
          <div className="space-y-2.5">
            {summary.byProject.map((item) => (
              <div key={item.project.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 truncate">
                    {item.project.name}{' '}
                    <span className="text-slate-400">
                      ({item.project.investor})
                    </span>
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                    {item.consents}/{item.total} ({item.pct}%) • {item.tripsCount}{' '}
                    wyj.
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            Aktywność notatek wg ról
          </h3>
          <div className="space-y-3 pt-1">
            {[
              {
                label: labels.TEREN,
                count: summary.terenNotes,
                color: 'bg-emerald-500',
              },
              {
                label: `${labels.PMO} / ${labels.IT}`,
                count: summary.pmoNotes,
                color: 'bg-indigo-500',
              },
              {
                label: labels.ASYSTENT,
                count: summary.asystentNotes,
                color: 'bg-amber-500',
              },
              {
                label: labels.PROJEKTANT,
                count: summary.designerNotes,
                color: 'bg-violet-500',
              },
            ].map((roleItem) => (
              <div key={roleItem.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {roleItem.label}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {roleItem.count} wpisów
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${roleItem.color}`}
                    style={{
                      width: `${Math.round(
                        (roleItem.count / maxRoleNotes) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
