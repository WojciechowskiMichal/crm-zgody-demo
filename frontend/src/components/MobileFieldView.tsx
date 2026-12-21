import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Compass,
  DownloadCloud,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import {
  DEFAULT_ROLE_LABELS,
  Plot,
  PlotStatus,
  Project,
  RoleLabels,
} from '../types/crm';
import {
  getGeoportalUrl,
  getPlotConsentStats,
  getPlotSlaAlerts,
  openPlotInGoogleMaps,
  sanitizePhoneForTel,
  SlaThresholds,
} from '../utils/crmHelpers';

interface MobileFieldViewProps {
  plots: Plot[];
  activeProject: Project;
  slaThresholds?: SlaThresholds;
  roleLabels?: RoleLabels;
  onUpdateOwnerStatus: (
    plotId: string,
    ownerId: string,
    status: PlotStatus
  ) => Promise<void>;
  onAddFieldNote: (plotId: string, text: string) => Promise<void>;
  onSelectPlot: (plotId: string) => void;
}

type OfflineQueueItem =
  | {
      id: string;
      type: 'OWNER_STATUS';
      plotId: string;
      ownerId: string;
      status: PlotStatus;
      createdAt: string;
    }
  | {
      id: string;
      type: 'FIELD_NOTE';
      plotId: string;
      text: string;
      createdAt: string;
    };

const OFFLINE_QUEUE_KEY = 'crm_zgody_offline_queue';
const OFFLINE_PLOTS_PREFIX = 'crm_zgody_offline_plots_';
const getOfflinePlotsKey = (projectId: string) =>
  `${OFFLINE_PLOTS_PREFIX}${projectId}`;

export function clearOfflineFieldCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(OFFLINE_PLOTS_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

function loadOfflineQueue(): OfflineQueueItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineQueueItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export const MobileFieldView: React.FC<MobileFieldViewProps> = ({
  plots,
  activeProject,
  slaThresholds,
  roleLabels,
  onUpdateOwnerStatus,
  onAddFieldNote,
  onSelectPlot,
}) => {
  const labels: RoleLabels = {
    ...DEFAULT_ROLE_LABELS,
    ...(roleLabels || {}),
  };
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>(() =>
    loadOfflineQueue()
  );
  const [cachedPlots, setCachedPlots] = useState<Plot[]>(() => {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(getOfflinePlotsKey(activeProject.id));
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [cacheSavedNotice, setCacheSavedNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Zapisuj automatycznie pobrane działki do cache przy połączeniu online
  useEffect(() => {
    if (plots.length > 0 && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(
          getOfflinePlotsKey(activeProject.id),
          JSON.stringify(plots)
        );
        setCachedPlots(plots);
      } catch {
        // ignore quota errors
      }
    }
  }, [plots, activeProject.id]);

  // Nasłuchuj zdarzeń online/offline
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    const queue = loadOfflineQueue();
    if (queue.length === 0 || !navigator.onLine) return;
    setSyncing(true);
    const remaining: OfflineQueueItem[] = [];

    for (const item of queue) {
      try {
        if (item.type === 'OWNER_STATUS') {
          await onUpdateOwnerStatus(item.plotId, item.ownerId, item.status);
        } else if (item.type === 'FIELD_NOTE') {
          await onAddFieldNote(item.plotId, item.text);
        }
      } catch {
        remaining.push(item);
      }
    }

    saveOfflineQueue(remaining);
    setOfflineQueue(remaining);
    setSyncing(false);
    if (remaining.length === 0) {
      setCacheSavedNotice('Zsynchronizowano wszystkie zmiany offline z serwerem.');
      setTimeout(() => setCacheSavedNotice(null), 4000);
    }
  }, [onUpdateOwnerStatus, onAddFieldNote]);

  // Automatyczna synchronizacja po odzyskaniu sieci
  useEffect(() => {
    if (isOnline && offlineQueue.length > 0 && !syncing) {
      syncOfflineQueue();
    }
  }, [isOnline, offlineQueue.length, syncing, syncOfflineQueue]);

  const handleSavePlotsForOffline = () => {
    const source = plots.length > 0 ? plots : cachedPlots;
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(
        getOfflinePlotsKey(activeProject.id),
        JSON.stringify(source)
      );
      setCachedPlots(source);
      setCacheSavedNotice(
        `Zapisano ${source.length} działek w pamięci offline przed wyjazdem.`
      );
      setTimeout(() => setCacheSavedNotice(null), 3500);
    } catch {
      setCacheSavedNotice('Nie udało się zapisać pamięci podręcznej.');
    }
  };

  const enqueueOfflineAction = (item: OfflineQueueItem) => {
    const next = [...offlineQueue, item];
    saveOfflineQueue(next);
    setOfflineQueue(next);
  };

  const handleStatusChange = async (
    plotId: string,
    ownerId: string,
    status: PlotStatus
  ) => {
    // Optymistyczna aktualizacja lokalnego cache
    setCachedPlots((prev) =>
      prev.map((p) =>
        p.id === plotId
          ? {
              ...p,
              owners: p.owners.map((o) =>
                o.id === ownerId ? { ...o, status } : o
              ),
            }
          : p
      )
    );

    if (!isOnline) {
      enqueueOfflineAction({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'OWNER_STATUS',
        plotId,
        ownerId,
        status,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    try {
      await onUpdateOwnerStatus(plotId, ownerId, status);
    } catch {
      enqueueOfflineAction({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'OWNER_STATUS',
        plotId,
        ownerId,
        status,
        createdAt: new Date().toISOString(),
      });
    }
  };

  const handleNoteSubmit = async (plotId: string) => {
    const val = (noteInputs[plotId] || '').trim();
    if (!val) return;
    setNoteInputs((prev) => ({ ...prev, [plotId]: '' }));

    if (!isOnline) {
      enqueueOfflineAction({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'FIELD_NOTE',
        plotId,
        text: val,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    try {
      await onAddFieldNote(plotId, val);
    } catch {
      enqueueOfflineAction({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'FIELD_NOTE',
        plotId,
        text: val,
        createdAt: new Date().toISOString(),
      });
    }
  };

  const displayedPlots = useMemo(
    () => (plots.length > 0 ? plots : cachedPlots),
    [plots, cachedPlots]
  );

  return (
    <div className="max-w-md mx-auto space-y-4 pb-8">
      <div className="rounded-2xl bg-slate-900 text-white p-4 shadow-md space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
              Tryb Terenowy (PWA Offline)
            </p>
            <h2 className="text-base font-bold">{activeProject.name}</h2>
            <p className="text-xs text-slate-400">
              Działki w projekcie: {displayedPlots.length}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${
              isOnline
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/25 text-amber-300'
            }`}
          >
            {isOnline ? (
              <>
                <Wifi className="w-3.5 h-3.5" />
                Online
              </>
            ) : (
              <>
                <CloudOff className="w-3.5 h-3.5" />
                Offline
              </>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
          <button
            type="button"
            onClick={handleSavePlotsForOffline}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-indigo-200 inline-flex items-center gap-1.5 transition"
          >
            <DownloadCloud className="w-3.5 h-3.5" />
            Zapisz działki offline
          </button>

          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={!isOnline || syncing}
              onClick={syncOfflineQueue}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Synchronizuj ({offlineQueue.length})
            </button>
          )}
        </div>
      </div>

      {cacheSavedNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{cacheSavedNotice}</span>
        </div>
      )}

      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
          <CloudOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Pracujesz w trybie offline. Zmiany statusów i notatki terenowe są
            zapisywane w kolejce ({offlineQueue.length}) i zostaną wysłane po
            odzyskaniu zasięgu.
          </span>
        </div>
      )}

      {displayedPlots.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Brak działek w tym projekcie.
        </div>
      ) : (
        displayedPlots.map((plot) => {
          const stats = getPlotConsentStats(plot);
          const alerts = getPlotSlaAlerts(plot, slaThresholds);
          const geoportalUrl = getGeoportalUrl(plot, activeProject);

          return (
            <div
              key={plot.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-slate-900">
                      Działka {plot.number}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                      {plot.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Obręb {activeProject.precinct} • Zgody:{' '}
                    <strong className="text-slate-800">
                      {stats.consentedCount}/{stats.totalOwners}
                    </strong>
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <a
                    href={geoportalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    Geoportal
                  </a>
                  <button
                    type="button"
                    onClick={() => openPlotInGoogleMaps(plot, activeProject)}
                    className="px-2.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Mapa
                  </button>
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

              <div className="space-y-2">
                {plot.owners.map((owner) => {
                  const validTel = sanitizePhoneForTel(owner.phone);
                  return (
                    <div
                      key={owner.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {owner.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Udział {owner.share} • {owner.phone || 'Brak telefonu'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {validTel ? (
                          <a
                            href={`tel:${validTel}`}
                            className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                            title={`Zadzwoń: ${validTel}`}
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          <span
                            className="p-2 rounded-lg bg-slate-200 text-slate-400 cursor-not-allowed"
                            title="Brak poprawnego numeru telefonu"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </span>
                        )}

                        <select
                          value={owner.status}
                          onChange={(e) =>
                            handleStatusChange(
                              plot.id,
                              owner.id,
                              e.target.value as PlotStatus
                            )
                          }
                          className="text-xs font-semibold rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="W biurze">W biurze</option>
                          <option value="W terenie">W terenie</option>
                          <option value="Zgoda">Zgoda</option>
                          <option value="Odmowa">Odmowa</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={noteInputs[plot.id] || ''}
                  onChange={(e) =>
                    setNoteInputs((prev) => ({
                      ...prev,
                      [plot.id]: e.target.value,
                    }))
                  }
                  placeholder="Notatka „Wizyta w terenie”..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleNoteSubmit(plot.id)}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" />
                  Dodaj
                </button>
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3" />
                  Brak usuwania notatek {labels.PMO}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPlot(plot.id)}
                  className="text-indigo-600 font-semibold hover:underline"
                >
                  Szczegóły działki →
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};
