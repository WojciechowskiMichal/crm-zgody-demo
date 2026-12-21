import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Compass,
  Download,
  FileArchive,
  FileBarChart2,
  FilePlus2,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  api,
  ApiError,
  clearTokens,
  getAccessToken,
  resolveApiUrl,
  restoreSession,
} from './api/client';
import { AuthScreen } from './components/AuthScreen';
import { ImportModal } from './components/ImportModal';
import { ITConsole, ITTab } from './components/ITConsole';
import {
  clearOfflineFieldCache,
  MobileFieldView,
} from './components/MobileFieldView';
import { NewPlotModal } from './components/NewPlotModal';
import { OwnersGroupView } from './components/OwnersGroupView';
import { PlotDetailPanel } from './components/PlotDetailPanel';
import { PlotsMapView } from './components/PlotsMapView';
import { ProjectModal } from './components/ProjectModal';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { StatementModal } from './components/StatementModal';
import { TeamStatsView } from './components/TeamStatsView';
import { TrashView } from './components/TrashView';
import { TripsCalendarView } from './components/TripsCalendarView';
import { exportProjectPackageZip } from './utils/exportZip';
import {
  AppSettings,
  AuditLogEntry,
  DEFAULT_SETTINGS,
  DesignerOption,
  HistoryType,
  KpiFilter,
  MailStatus,
  Plot,
  PlotStatus,
  Project,
  Role,
  TrashedPlot,
  Trip,
  UserAccount,
} from './types/crm';
import {
  ALL_PLOT_STATUSES,
  CsvImportPlotPayload,
  getPlotConsentStats,
  getPlotSlaAlerts,
  getPlotTripsCount,
  isPlotCompleted,
  isPositiveConsent,
  SlaThresholds,
  triggerBlobDownload,
} from './utils/crmHelpers';
import { UldkParcelResult } from './utils/uldk';

const STATUS_BADGE_MAP: Record<PlotStatus, string> = {
  Zgoda: 'bg-emerald-100 text-emerald-800',
  'Zgoda Ustna': 'bg-emerald-100 text-emerald-800',
  'Zgoda warunkowa': 'bg-teal-100 text-teal-800',
  'Ośw. C': 'bg-green-100 text-green-800',
  'W biurze': 'bg-indigo-100 text-indigo-800',
  'W terenie': 'bg-orange-100 text-orange-800',
  Poczta: 'bg-blue-100 text-blue-800',
  Odmowa: 'bg-rose-100 text-rose-800',
  'Po stronie Projektanta': 'bg-purple-100 text-purple-800',
};

export function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [plots, setPlots] = useState<Plot[]>([]);
  const [trashedPlots, setTrashedPlots] = useState<TrashedPlot[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [designers, setDesigners] = useState<DesignerOption[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [mainSection, setMainSection] = useState<
    | 'crm'
    | 'owners'
    | 'map'
    | 'trips'
    | 'stats'
    | 'reports'
    | 'trash'
    | 'settings'
  >('crm');
  const [showMobileView, setShowMobileView] = useState(false);
  const [itTab, setItTab] = useState<ITTab>('projects');
  const [kpiFilter, setKpiFilter] = useState<KpiFilter>('Wszystkie');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(null);
  const [selectedPlotIds, setSelectedPlotIds] = useState<string[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Masowa edycja
  const [bulkStatus, setBulkStatus] = useState<PlotStatus>('Zgoda');
  const [bulkDesignerId, setBulkDesignerId] = useState<string>('');

  // Modale
  const [printPlot, setPrintPlot] = useState<Plot | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showNewPlotModal, setShowNewPlotModal] = useState(false);
  const [projectModalState, setProjectModalState] = useState<
    { mode: 'create' } | { mode: 'edit'; project: Project } | null
  >(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const showError = useCallback((err: unknown, fallback: string) => {
    const msg = err instanceof ApiError ? err.message : fallback;
    setErrorBanner(msg);
  }, []);

  const loadWorkspaceData = useCallback(
    async (user: UserAccount) => {
      const [projRes, plotsRes, tripsRes, settingsRes, designersRes] = await Promise.all([
        api.projects.list(),
        api.plots.list(),
        api.trips.list(),
        api.settings.get(),
        api.plots.listDesigners().catch(() => ({ designers: [] })),
      ]);

      setProjects(projRes.projects);
      setPlots(plotsRes.plots);
      setTrips(tripsRes.trips);
      setSettings(settingsRes.settings);
      setDesigners(designersRes.designers);

      setActiveProjectId((prev) => {
        if (prev && projRes.projects.some((p) => p.id === prev)) return prev;
        return projRes.projects[0]?.id || '';
      });

      if (user.role === 'PMO' || user.role === 'IT') {
        const trashRes = await api.plots.trash();
        setTrashedPlots(trashRes.plots);
      } else {
        setTrashedPlots([]);
      }

      if (user.role === 'IT') {
        const [usersRes, logsRes] = await Promise.all([
          api.users.list(),
          api.auditLogs.list(200),
        ]);
        setUsers(usersRes.users);
        setAuditLogs(logsRes.logs);
      }
    },
    []
  );

  // Przywracanie sesji przy starcie
  useEffect(() => {
    let active = true;
    const init = async () => {
      let token = getAccessToken();
      if (!token) {
        token = await restoreSession();
      }
      if (!token) {
        if (active) setBootstrapping(false);
        return;
      }
      try {
        const { user } = await api.auth.me();
        if (!active) return;
        setCurrentUser(user);
        setShowMobileView(user.role === 'TEREN');
        await loadWorkspaceData(user);
      } catch {
        clearTokens();
      } finally {
        if (active) setBootstrapping(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  const refreshAll = useCallback(async () => {
    if (!currentUser) return;
    try {
      await loadWorkspaceData(currentUser);
    } catch (err) {
      showError(err, 'Nie udało się odświeżyć danych z serwera.');
    }
  }, [currentUser, loadWorkspaceData, showError]);

  const refreshPlots = useCallback(async () => {
    try {
      const [plotsRes, tripsRes] = await Promise.all([
        api.plots.list(),
        api.trips.list(),
      ]);
      setPlots(plotsRes.plots);
      setTrips(tripsRes.trips);
      if (currentUser?.role === 'PMO' || currentUser?.role === 'IT') {
        const trashRes = await api.plots.trash();
        setTrashedPlots(trashRes.plots);
      }
      if (currentUser?.role === 'IT') {
        const logsRes = await api.auditLogs.list(200);
        setAuditLogs(logsRes.logs);
      }
    } catch (err) {
      showError(err, 'Nie udało się odświeżyć listy działek.');
    }
  }, [currentUser?.role, showError]);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const projectPlots = useMemo(
    () => plots.filter((p) => p.projectId === activeProjectId),
    [plots, activeProjectId]
  );

  // Czyszczenie zaznaczeń masowych przy zmianie projektu
  useEffect(() => {
    setSelectedPlotIds([]);
    setKpiFilter('Wszystkie');
    setSearchQuery('');
    const first = plots.find((p) => p.projectId === activeProjectId);
    setSelectedPlotId(first ? first.id : null);
  }, [activeProjectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const slaThresholds: SlaThresholds = useMemo(
    () => ({
      mailDays: settings.slaMailDays,
      designerDays: settings.slaDesignerDays,
      progressDays: settings.slaFieldDays,
    }),
    [settings.slaMailDays, settings.slaDesignerDays, settings.slaFieldDays]
  );

  const kpiStats = useMemo(() => {
    const total = projectPlots.length;
    const consents = projectPlots.filter((p) =>
      isPositiveConsent(p.status)
    ).length;
    const inOffice = projectPlots.filter(
      (p) => p.status === 'W biurze'
    ).length;
    const inField = projectPlots.filter(
      (p) => p.status === 'W terenie'
    ).length;
    const mail = projectPlots.filter((p) => p.status === 'Poczta').length;
    const refusal = projectPlots.filter((p) => p.status === 'Odmowa').length;
    const designer = projectPlots.filter(
      (p) => p.status === 'Po stronie Projektanta'
    ).length;
    const slaAlerts = projectPlots.filter(
      (p) => getPlotSlaAlerts(p, slaThresholds).length > 0
    ).length;
    const completed = projectPlots.filter((p) =>
      isPlotCompleted(p.status)
    ).length;
    return {
      total,
      consents,
      inOffice,
      inField,
      mail,
      refusal,
      designer,
      slaAlerts,
      completed,
    };
  }, [projectPlots, slaThresholds]);

  const filteredPlots = useMemo(() => {
    return projectPlots.filter((p) => {
      if (kpiFilter === 'Zgody (Wszystkie)' && !isPositiveConsent(p.status))
        return false;
      if (kpiFilter === 'W biurze' && p.status !== 'W biurze') return false;
      if (kpiFilter === 'W terenie' && p.status !== 'W terenie') return false;
      if (kpiFilter === 'Poczta' && p.status !== 'Poczta') return false;
      if (kpiFilter === 'Odmowa' && p.status !== 'Odmowa') return false;
      if (
        kpiFilter === 'Zadania projektanta' &&
        p.status !== 'Po stronie Projektanta'
      )
        return false;
      if (
        kpiFilter === 'Alerty SLA' &&
        getPlotSlaAlerts(p, slaThresholds).length === 0
      )
        return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inNumber = p.number.toLowerCase().includes(q);
        const inTeryt = p.teryt.toLowerCase().includes(q);
        const inOwner = p.owners.some((o) => o.name.toLowerCase().includes(q));
        if (!inNumber && !inTeryt && !inOwner) return false;
      }
      return true;
    });
  }, [projectPlots, kpiFilter, searchQuery, slaThresholds]);

  const selectedPlot = useMemo(
    () => projectPlots.find((p) => p.id === selectedPlotId) || null,
    [projectPlots, selectedPlotId]
  );

  const handleAuthenticated = async (user: UserAccount) => {
    setCurrentUser(user);
    setShowMobileView(user.role === 'TEREN');
    setMainSection(user.mustChangePassword ? 'settings' : 'crm');
    setItTab('projects');
    try {
      await loadWorkspaceData(user);
    } catch (err) {
      showError(err, 'Zalogowano, ale nie udało się pobrać danych projektu.');
    }
  };

  const handleLogout = async () => {
    try {
      await api.auth.logout();
    } catch {
      // ignore
    }
    clearTokens();
    clearOfflineFieldCache();
    setCurrentUser(null);
    setProjects([]);
    setPlots([]);
    setTrips([]);
    setUsers([]);
    setAuditLogs([]);
  };

  useEffect(() => {
    document.title = `${settings.appName || 'CRM-Zgody'} — ${
      settings.companyName || 'Techsoft'
    }`;
  }, [settings.appName, settings.companyName]);

  // --- Akcje na projektach ---
  const handleSaveProject = async (data: {
    name: string;
    precinct: string;
    investor: string;
  }) => {
    if (!projectModalState) return;
    try {
      if (projectModalState.mode === 'create') {
        const res = await api.projects.create(data);
        await refreshAll();
        setActiveProjectId(res.project.id);
      } else {
        await api.projects.update(projectModalState.project.id, data);
        await refreshAll();
      }
      setProjectModalState(null);
    } catch (err) {
      showError(err, 'Nie udało się zapisać projektu.');
    }
  };

  const handleConfirmDeleteProject = async () => {
    if (!projectToDelete || projects.length <= 1) return;
    try {
      await api.projects.remove(projectToDelete.id);
      const remaining = projects.filter((p) => p.id !== projectToDelete.id);
      if (activeProjectId === projectToDelete.id && remaining[0]) {
        setActiveProjectId(remaining[0].id);
      }
      setProjectToDelete(null);
      await refreshAll();
    } catch (err) {
      showError(err, 'Nie udało się usunąć projektu.');
    }
  };

  // --- Akcje na działkach ---
  const handleChangePlotStatus = async (plotId: string, status: PlotStatus) => {
    try {
      await api.plots.update(plotId, { status });
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zmienić statusu działki.');
    }
  };

  const handleUpdatePlot = async (
    plotId: string,
    data: {
      number?: string;
      teryt?: string;
      importance?: 'P1' | 'P3';
      priority?: Plot['priority'];
      isBlocked?: boolean;
    }
  ) => {
    try {
      await api.plots.update(plotId, data);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zaktualizować działki.');
      throw err;
    }
  };

  const handleDeletePlot = async (plotId: string) => {
    try {
      await api.plots.delete(plotId);
      setSelectedPlotId((prev) => (prev === plotId ? null : prev));
      setSelectedPlotIds((prev) => prev.filter((id) => id !== plotId));
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć działki.');
      throw err;
    }
  };

  const handleAdjustTrips = async (plotId: string, delta: number) => {
    const target = plots.find((p) => p.id === plotId);
    if (!target) return;
    try {
      await api.plots.update(plotId, {
        manualTripsAdjustment: (target.manualTripsAdjustment || 0) + delta,
      });
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się skorygować licznika wyjazdów.');
    }
  };

  const handleAddOwner = async (
    plotId: string,
    owner: { name: string; phone: string; address?: string; share: string }
  ) => {
    try {
      await api.plots.addOwner(plotId, { ...owner, status: 'W biurze' });
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się dodać właściciela.');
    }
  };

  const handleUpdateOwner = async (
    plotId: string,
    ownerId: string,
    data: {
      name?: string;
      phone?: string;
      address?: string;
      share?: string;
      status?: PlotStatus;
    }
  ) => {
    try {
      await api.plots.updateOwner(plotId, ownerId, data);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zaktualizować danych właściciela.');
    }
  };

  const handleUpdateOwnerStatus = async (
    plotId: string,
    ownerId: string,
    status: PlotStatus
  ) => {
    await handleUpdateOwner(plotId, ownerId, { status });
  };

  const handleDeleteOwner = async (plotId: string, ownerId: string) => {
    try {
      await api.plots.removeOwner(plotId, ownerId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć właściciela.');
    }
  };

  const handleAddNote = async (
    plotId: string,
    type: HistoryType,
    content: string
  ) => {
    try {
      await api.plots.addNote(plotId, content, type);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zapisać notatki.');
    }
  };

  const handleDeleteNote = async (plotId: string, noteId: string) => {
    try {
      await api.plots.removeNote(plotId, noteId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć notatki.');
    }
  };

  const handleAddShipment = async (plotId: string) => {
    try {
      await api.plots.addShipment(plotId, { status: 'WYSLANO' });
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się dodać wysyłki pocztowej.');
    }
  };

  const handleUpdateShipment = async (
    plotId: string,
    shipmentId: string,
    data: { status?: MailStatus; sentDate2?: string | null }
  ) => {
    try {
      await api.plots.updateShipment(plotId, shipmentId, data);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zaktualizować przesyłki.');
    }
  };

  const handleDeleteShipment = async (plotId: string, shipmentId: string) => {
    try {
      await api.plots.removeShipment(plotId, shipmentId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć przesyłki.');
    }
  };

  const handleAddDesignerTask = async (
    plotId: string,
    question: string,
    assignedToId?: string | null
  ) => {
    try {
      await api.plots.addDesignerTask(plotId, question, assignedToId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zlecić zadania projektantowi.');
    }
  };

  const handleAssignPlotDesigner = async (
    plotId: string,
    assignedDesignerId: string | null
  ) => {
    try {
      await api.plots.update(plotId, { assignedDesignerId });
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się przypisać projektanta do działki.');
    }
  };

  const handleResolveDesignerTask = async (
    plotId: string,
    taskId: string,
    resolution: string
  ) => {
    try {
      await api.plots.resolveDesignerTask(plotId, taskId, resolution);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się rozwiązać zadania.');
    }
  };

  const handleDeleteDesignerTask = async (plotId: string, taskId: string) => {
    try {
      await api.plots.removeDesignerTask(plotId, taskId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć zlecenia projektanta.');
    }
  };

  const handleUploadAttachment = async (plotId: string, file: File) => {
    try {
      await api.plots.uploadAttachment(plotId, file);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się przesłać załącznika.');
    }
  };

  const handleDownloadAttachment = async (
    attachmentId: string,
    filename: string
  ) => {
    try {
      const blob = await api.plots.downloadAttachmentBlob(attachmentId);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      showError(err, 'Nie udało się pobrać załącznika.');
    }
  };

  const handleDeleteAttachment = async (
    plotId: string,
    attachmentId: string
  ) => {
    try {
      await api.plots.removeAttachment(plotId, attachmentId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć załącznika.');
    }
  };

  // --- Masowa edycja ---
  const toggleSelectPlot = (id: string) => {
    setSelectedPlotIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    if (
      filteredPlots.length > 0 &&
      filteredPlots.every((p) => selectedPlotIds.includes(p.id))
    ) {
      setSelectedPlotIds([]);
    } else {
      setSelectedPlotIds(filteredPlots.map((p) => p.id));
    }
  };

  const handleBulkStatusApply = async () => {
    if (selectedPlotIds.length === 0 || !activeProject) return;
    try {
      await api.plots.bulk({
        projectId: activeProject.id,
        plotIds: selectedPlotIds,
        status: bulkStatus,
      });
      setSelectedPlotIds([]);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zastosować masowej zmiany statusu.');
    }
  };

  const handleBulkBlockToggle = async (blockValue: boolean) => {
    if (selectedPlotIds.length === 0 || !activeProject) return;
    try {
      await api.plots.bulk({
        projectId: activeProject.id,
        plotIds: selectedPlotIds,
        isBlocked: blockValue,
      });
      setSelectedPlotIds([]);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zmienić blokady zaznaczonych działek.');
    }
  };

  const handleBulkAssignDesigner = async () => {
    if (selectedPlotIds.length === 0 || !activeProject) return;
    try {
      await api.plots.bulk({
        projectId: activeProject.id,
        plotIds: selectedPlotIds,
        assignedDesignerId: bulkDesignerId || null,
      });
      setSelectedPlotIds([]);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się przypisać projektanta do zaznaczonych działek.');
    }
  };

  const handleBulkDeletePlots = async () => {
    if (selectedPlotIds.length === 0 || !activeProject) return;
    if (
      !window.confirm(
        `Czy na pewno chcesz przenieść zaznaczone działki (${selectedPlotIds.length}) do Kosza na 30 dni?`
      )
    ) {
      return;
    }
    try {
      await api.plots.bulkDelete({
        projectId: activeProject.id,
        plotIds: selectedPlotIds,
      });
      if (selectedPlotId && selectedPlotIds.includes(selectedPlotId)) {
        setSelectedPlotId(null);
      }
      setSelectedPlotIds([]);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć zaznaczonych działek.');
    }
  };

  const handleRestorePlotFromTrash = async (plotId: string) => {
    try {
      await api.plots.restore(plotId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się przywrócić działki z Kosza.');
    }
  };

  const handlePermanentDeleteFromTrash = async (plotId: string) => {
    try {
      await api.plots.permanentDelete(plotId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się trwale usunąć działki.');
    }
  };

  // --- Dodawanie z ULDK, CSV, Eksport ---
  const handleAddPlotFromUldk = async (parcel: UldkParcelResult) => {
    if (!activeProject) return;
    try {
      const res = await api.plots.create({
        projectId: activeProject.id,
        number: parcel.parcel || parcel.teryt,
        teryt: parcel.teryt,
        importance: 'P1',
        priority: 'NORMAL',
        status: 'W biurze',
      });
      await refreshPlots();
      setSelectedPlotId(res.plot.id);
    } catch (err) {
      showError(err, 'Nie udało się dodać działki z Geoportal 2.');
    }
  };

  const handleImportCsvPlots = async (items: CsvImportPlotPayload[]) => {
    try {
      for (const item of items) {
        await api.plots.create(item);
      }
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zaimportować wszystkich działek.');
    }
  };

  const handleExportCsv = async () => {
    if (!activeProject) return;
    try {
      const blob = await api.projects.exportCsvBlob(activeProject.id);
      const safeName = (activeProject.precinct || activeProject.name || activeProject.id)
        .toLowerCase()
        .replace(/[<>:"/\\|?*\s]+/g, '-');
      triggerBlobDownload(blob, `crm-zgody-${safeName}.csv`);
    } catch (err) {
      showError(err, 'Nie udało się wyeksportować pliku CSV.');
    }
  };

  const [exportingZip, setExportingZip] = useState(false);
  const [zipNotice, setZipNotice] = useState<string | null>(null);

  const handleExportProjectZip = async () => {
    if (!activeProject || exportingZip) return;
    setExportingZip(true);
    setZipNotice(null);
    try {
      const result = await exportProjectPackageZip({
        project: activeProject,
        plots: projectPlots,
        settings,
        slaThresholds,
      });
      setZipNotice(
        result.failedAttachments.length > 0
          ? `Pobrano ${result.filename} (${result.plotsCount} działek, ${result.downloadedAttachments} załączników; pominięto ${result.failedAttachments.length} niedostępnych załączników).`
          : `Pobrano ${result.filename} (${result.plotsCount} działek, ${result.downloadedAttachments} załączników).`
      );
      setTimeout(() => setZipNotice(null), 6000);
    } catch (err) {
      showError(err, 'Nie udało się wygenerować paczki ZIP projektu.');
    } finally {
      setExportingZip(false);
    }
  };

  // --- Wyjazdy ---
  const handleCreateTrip = async (payload: {
    projectId: string;
    locality: string;
    dateFrom: string;
    dateTo: string;
    plotIds: string[];
  }) => {
    try {
      await api.trips.create(payload);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się zapisać wyjazdu.');
    }
  };

  const handleDeleteTrip = async (tripId: string) => {
    try {
      await api.trips.remove(tripId);
      await refreshPlots();
    } catch (err) {
      showError(err, 'Nie udało się usunąć wyjazdu.');
    }
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
        <p className="text-sm text-slate-300 font-medium">
          Łączenie z serwerem Techsoft CRM-Zgody...
        </p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        allowedDomain={settings.allowedDomain}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const canManageProjects =
    currentUser.role === 'PMO' || currentUser.role === 'IT';
  const isCompactTable = settings.tableDensity === 'compact';
  const consentPercent =
    kpiStats.total > 0
      ? Math.round((kpiStats.completed / kpiStats.total) * 100)
      : 0;

  const crmWorkspace = activeProject ? (
    <div className="space-y-5">
      {/* Nagłówek kontekstowy sekcji głównej */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-display">
              {activeProject.name}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-100/80 text-indigo-800 border border-indigo-200/80 text-[11px] font-bold">
              Obręb: {activeProject.precinct}
            </span>
            {canManageProjects && (
              <button
                type="button"
                onClick={() =>
                  setProjectModalState({ mode: 'edit', project: activeProject })
                }
                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition"
                title={`Edytuj projekt ${activeProject.name}`}
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Inwestor:{' '}
            <strong className="text-slate-700">{activeProject.investor}</strong>{' '}
            <span className="text-slate-300 mx-1">•</span> Postęp:{' '}
            <strong className="text-emerald-700">{consentPercent}%</strong> (
            {kpiStats.completed}/{kpiStats.total} działek)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-full bg-white border border-slate-200/90 shadow-soft text-xs font-semibold text-slate-700">
            Widok:{' '}
            <span className="text-indigo-600 font-bold">
              {filteredPlots.length}
            </span>{' '}
            z {projectPlots.length} działek
          </span>
        </div>
      </div>

      {/* Pasek KPI (7 klikalnych kafelków) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {(
          [
            {
              key: 'Wszystkie' as KpiFilter,
              label: 'Wszystkie',
              value: kpiStats.total,
              sub: `Ukończono: ${kpiStats.completed}`,
              icon: Layers,
              gradient: 'from-white to-slate-50/90',
              border: 'border-slate-200/90',
              iconBox: 'bg-slate-900 text-white',
              valueColor: 'text-slate-900',
              activeRing: 'ring-2 ring-slate-900 border-slate-900 shadow-md',
            },
            {
              key: 'Zgody (Wszystkie)' as KpiFilter,
              label: 'Zgody (Wszystkie)',
              value: kpiStats.consents,
              sub: 'Zgoda / Ustna / War. / C',
              icon: CheckCircle2,
              gradient: 'from-white to-emerald-50/70',
              border: 'border-emerald-200/80',
              iconBox: 'bg-emerald-600 text-white',
              valueColor: 'text-emerald-900',
              activeRing:
                'ring-2 ring-emerald-500 border-emerald-500 shadow-md',
            },
            {
              key: 'W biurze' as KpiFilter,
              label: 'W biurze',
              value: kpiStats.inOffice,
              sub: 'Jeszcze przed terenem',
              icon: Building2,
              gradient: 'from-white to-indigo-50/70',
              border: 'border-indigo-200/80',
              iconBox: 'bg-indigo-600 text-white',
              valueColor: 'text-indigo-900',
              activeRing: 'ring-2 ring-indigo-500 border-indigo-500 shadow-md',
            },
            {
              key: 'W terenie' as KpiFilter,
              label: 'W terenie',
              value: kpiStats.inField,
              sub: 'Zawiezione w teren',
              icon: MapPin,
              gradient: 'from-white to-orange-50/70',
              border: 'border-orange-200/80',
              iconBox: 'bg-orange-500 text-white',
              valueColor: 'text-orange-900',
              activeRing: 'ring-2 ring-orange-500 border-orange-500 shadow-md',
            },
            {
              key: 'Poczta' as KpiFilter,
              label: 'Poczta',
              value: kpiStats.mail,
              sub: 'Wysyłki i awiza',
              icon: Mail,
              gradient: 'from-white to-blue-50/70',
              border: 'border-blue-200/80',
              iconBox: 'bg-blue-600 text-white',
              valueColor: 'text-blue-900',
              activeRing: 'ring-2 ring-blue-500 border-blue-500 shadow-md',
            },
            {
              key: 'Odmowa' as KpiFilter,
              label: 'Odmowa',
              value: kpiStats.refusal,
              sub: 'Wymaga eskalacji',
              icon: XCircle,
              gradient: 'from-white to-rose-50/70',
              border: 'border-rose-200/80',
              iconBox: 'bg-rose-600 text-white',
              valueColor: 'text-rose-900',
              activeRing: 'ring-2 ring-rose-500 border-rose-500 shadow-md',
            },
            {
              key: 'Zadania projektanta' as KpiFilter,
              label: 'Zadania projektanta',
              value: kpiStats.designer,
              sub: 'Po stronie Projektanta',
              icon: Compass,
              gradient: 'from-white to-purple-50/70',
              border: 'border-purple-200/80',
              iconBox: 'bg-purple-600 text-white',
              valueColor: 'text-purple-900',
              activeRing: 'ring-2 ring-purple-500 border-purple-500 shadow-md',
            },
          ] as const
        ).map((card) => {
          const Icon = card.icon;
          const isActive = kpiFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setKpiFilter(card.key)}
              className={`group text-left p-4 rounded-2xl border bg-gradient-to-br ${card.gradient} transition-all duration-150 shadow-soft hover:-translate-y-0.5 hover:shadow-md ${
                isActive ? card.activeRing : card.border
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">
                  {card.label}
                </span>
                <div
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shadow-sm ${card.iconBox}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
              </div>
              <p
                className={`text-2xl font-extrabold mt-2 tracking-tight font-display tabular-nums ${card.valueColor}`}
              >
                {card.value}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {card.sub}
              </p>
            </button>
          );
        })}
      </div>

      {/* Pasek wyszukiwania, filtra SLA oraz narzędzi */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-soft flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Szukaj po nr działki, TERYT lub właścicielu..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              setKpiFilter(
                kpiFilter === 'Alerty SLA' ? 'Wszystkie' : 'Alerty SLA'
              )
            }
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition ${
              kpiFilter === 'Alerty SLA'
                ? 'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-500/20'
                : 'bg-rose-50/80 text-rose-700 border-rose-200 hover:bg-rose-100'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Alerty SLA ({kpiStats.slaAlerts})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageProjects && (
            <>
              <button
                type="button"
                onClick={() => setShowNewPlotModal(true)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Dodaj działkę
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Eksport CSV
              </button>
              <button
                type="button"
                onClick={handleExportProjectZip}
                disabled={exportingZip}
                className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-800 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                {exportingZip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileArchive className="w-3.5 h-3.5" />
                )}
                Eksportuj paczkę (ZIP)
              </button>
            </>
          )}
        </div>
      </div>

      {zipNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{zipNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setZipNotice(null)}
            className="p-1 rounded-lg hover:bg-emerald-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Pasek masowej edycji */}
      {selectedPlotIds.length > 0 && canManageProjects && (
        <div className="bg-gradient-to-r from-indigo-950 to-slate-900 text-white rounded-2xl p-3.5 shadow-lg flex flex-wrap items-center justify-between gap-3 border border-indigo-500/30">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CheckSquare className="w-4 h-4 text-indigo-300" />
            Zaznaczono działek: <strong>{selectedPlotIds.length}</strong>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as PlotStatus)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold"
            >
              {ALL_PLOT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleBulkStatusApply}
              className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-semibold"
            >
              Zmień status
            </button>

            <select
              value={bulkDesignerId}
              onChange={(e) => setBulkDesignerId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold"
            >
              <option value="">Brak projektanta</option>
              {designers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleBulkAssignDesigner}
              className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-semibold"
            >
              Przypisz projektanta
            </button>

            <button
              type="button"
              onClick={() => handleBulkBlockToggle(true)}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Lock className="w-3 h-3" />
              Zablokuj
            </button>
            <button
              type="button"
              onClick={() => handleBulkBlockToggle(false)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Unlock className="w-3 h-3" />
              Odblokuj
            </button>
            <button
              type="button"
              onClick={handleBulkDeletePlots}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              Usuń zaznaczone
            </button>
          </div>
        </div>
      )}

      {/* Widok mobilny (automatyczny dla TEREN lub przełączony) */}
      {showMobileView ? (
        <MobileFieldView
          plots={filteredPlots}
          activeProject={activeProject}
          slaThresholds={slaThresholds}
          roleLabels={settings.roleLabels}
          onUpdateOwnerStatus={handleUpdateOwnerStatus}
          onAddFieldNote={async (plotId, text) =>
            handleAddNote(plotId, 'WIZYTA', text)
          }
          onSelectPlot={(id) => {
            setSelectedPlotId(id);
            setShowMobileView(false);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Tabela działek */}
          <div
            className={`${
              selectedPlot ? 'xl:col-span-7' : 'xl:col-span-12'
            } bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden`}
          >
            {projectPlots.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <Layers className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-base font-bold text-slate-800">
                  Ten projekt nie ma jeszcze żadnych działek
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Projekt <strong>{activeProject.name}</strong> jest w pełni
                  odizolowany od pozostałych obrębów. Dodaj pierwszą działkę
                  ręcznie, z Mapy działek (Geoportal 2) lub zaimportuj plik CSV.
                </p>
                {canManageProjects && (
                  <div className="pt-2 flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewPlotModal(true)}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      + Dodaj pierwszą działkę
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowImportModal(true)}
                      className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold"
                    >
                      Importuj z CSV
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto crm-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/90 text-[11px] uppercase tracking-wider text-slate-500 font-bold border-b border-slate-200">
                    <tr>
                      {canManageProjects && (
                        <th className="px-3.5 py-3 w-8">
                          <input
                            type="checkbox"
                            checked={
                              filteredPlots.length > 0 &&
                              filteredPlots.every((p) =>
                                selectedPlotIds.includes(p.id)
                              )
                            }
                            onChange={toggleSelectAllFiltered}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                        </th>
                      )}
                      <th className="px-3.5 py-3">Działka</th>
                      {settings.showColumnTeryt && (
                        <th className="px-3.5 py-3">TERYT</th>
                      )}
                      {settings.showColumnImportance && (
                        <th className="px-3.5 py-3">Ważność</th>
                      )}
                      <th className="px-3.5 py-3">Status</th>
                      <th className="px-3.5 py-3">Projektant</th>
                      <th className="px-3.5 py-3">Zgody</th>
                      {settings.showColumnTrips && (
                        <th className="px-3.5 py-3">Wyjazdy</th>
                      )}
                      <th className="px-3.5 py-3">Alerty SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPlots.map((plot) => {
                      const stats = getPlotConsentStats(plot);
                      const alerts = getPlotSlaAlerts(plot, slaThresholds);
                      const tripsCount = getPlotTripsCount(plot);
                      const isSelected = selectedPlotId === plot.id;

                      return (
                        <tr
                          key={plot.id}
                          onClick={() => setSelectedPlotId(plot.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-indigo-50/80 ring-1 ring-inset ring-indigo-200'
                              : 'hover:bg-slate-50/90'
                          }`}
                        >
                          {canManageProjects && (
                            <td
                              className={`px-3.5 ${
                                isCompactTable ? 'py-2' : 'py-3'
                              }`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={selectedPlotIds.includes(plot.id)}
                                onChange={() => toggleSelectPlot(plot.id)}
                                className="rounded border-slate-300 text-indigo-600"
                              />
                            </td>
                          )}
                          <td
                            className={`px-3.5 ${
                              isCompactTable ? 'py-2' : 'py-3'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900 text-sm">
                                {plot.number}
                              </span>
                              {plot.isBlocked && (
                                <Lock
                                  className="w-3.5 h-3.5 text-rose-500"
                                  aria-label="Zablokowana"
                                />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate max-w-[160px]">
                              {plot.owners[0]?.name || 'Brak właściciela'}
                              {plot.owners.length > 1
                                ? ` +${plot.owners.length - 1}`
                                : ''}
                            </p>
                            {(plot.locality || plot.address) && (
                              <p className="text-[10px] text-slate-400 truncate max-w-[160px]">
                                {[plot.locality, plot.address]
                                  .filter(Boolean)
                                  .join(', ')}
                              </p>
                            )}
                          </td>
                          {settings.showColumnTeryt && (
                            <td
                              className={`px-3.5 ${
                                isCompactTable ? 'py-2' : 'py-3'
                              } font-mono text-[11px] text-slate-500`}
                            >
                              {plot.teryt || '—'}
                            </td>
                          )}
                          {settings.showColumnImportance && (
                            <td
                              className={`px-3.5 ${
                                isCompactTable ? 'py-2' : 'py-3'
                              }`}
                            >
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  plot.importance === 'P1'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {plot.importance}
                              </span>
                            </td>
                          )}
                          <td
                            className={`px-3.5 ${
                              isCompactTable ? 'py-2' : 'py-3'
                            }`}
                          >
                            <span
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                                STATUS_BADGE_MAP[plot.status]
                              }`}
                            >
                              {plot.status}
                            </span>
                          </td>
                          <td
                            className={`px-3.5 ${
                              isCompactTable ? 'py-2' : 'py-3'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canManageProjects || currentUser.role === 'ASYSTENT' ? (
                              <select
                                value={plot.assignedDesignerId || ''}
                                onChange={(e) =>
                                  handleAssignPlotDesigner(
                                    plot.id,
                                    e.target.value || null
                                  )
                                }
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-700 max-w-[150px]"
                                title="Przypisz projektanta"
                              >
                                <option value="">— Brak —</option>
                                {designers.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[11px] text-slate-600">
                                {plot.assignedDesignerName || '—'}
                              </span>
                            )}
                          </td>
                          <td
                            className={`px-3.5 ${
                              isCompactTable ? 'py-2' : 'py-3'
                            }`}
                          >
                            <span className="font-bold text-slate-800 tabular-nums">
                              {stats.consentedCount}/{stats.totalOwners}
                            </span>{' '}
                            <span className="text-slate-400 tabular-nums">
                              ({stats.percent}%)
                            </span>
                          </td>
                          {settings.showColumnTrips && (
                            <td
                              className={`px-3.5 ${
                                isCompactTable ? 'py-2' : 'py-3'
                              }`}
                            >
                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-bold tabular-nums">
                                {tripsCount}
                              </span>
                            </td>
                          )}
                          <td
                            className={`px-3.5 ${
                              isCompactTable ? 'py-2' : 'py-3'
                            }`}
                          >
                            {alerts.length > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-bold whitespace-nowrap">
                                <AlertTriangle className="w-3 h-3" />
                                {alerts[0].label}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredPlots.length === 0 && (
                      <tr>
                        <td
                          colSpan={9}
                          className="px-6 py-10 text-center text-xs text-slate-500"
                        >
                          Brak działek spełniających wybrane kryteria filtrowania.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Karta działki */}
          {selectedPlot && (
            <div className="xl:col-span-5">
              <PlotDetailPanel
                plot={selectedPlot}
                project={activeProject}
                currentUser={currentUser}
                designers={designers}
                companyName={settings.companyName}
                roleLabels={settings.roleLabels}
                slaThresholds={slaThresholds}
                onClose={() => setSelectedPlotId(null)}
                onChangePlotStatus={handleChangePlotStatus}
                onUpdatePlot={handleUpdatePlot}
                onDeletePlot={handleDeletePlot}
                onAdjustTrips={handleAdjustTrips}
                onAddOwner={handleAddOwner}
                onUpdateOwner={handleUpdateOwner}
                onUpdateOwnerStatus={handleUpdateOwnerStatus}
                onDeleteOwner={handleDeleteOwner}
                onAddNote={handleAddNote}
                onDeleteNote={handleDeleteNote}
                onAddShipment={handleAddShipment}
                onUpdateShipment={handleUpdateShipment}
                onDeleteShipment={handleDeleteShipment}
                onAddDesignerTask={handleAddDesignerTask}
                onResolveDesignerTask={handleResolveDesignerTask}
                onDeleteDesignerTask={handleDeleteDesignerTask}
                onUploadAttachment={handleUploadAttachment}
                onDownloadAttachment={handleDownloadAttachment}
                onDeleteAttachment={handleDeleteAttachment}
                onOpenStatement={(p) => setPrintPlot(p)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  ) : (
    <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
      Brak projektów w bazie danych.
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100/70 flex flex-col lg:flex-row">
      {/* Ciemny lewy sidebar */}
      <aside className="no-print lg:w-72 shrink-0 bg-slate-950 text-slate-100 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800/80 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -left-24 w-64 h-64 rounded-full bg-indigo-600/15 blur-3xl" />

        <div className="relative p-5 space-y-5">
          {/* Logo i nazwa firmy */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              {settings.logoUrl ? (
                <img
                  src={resolveApiUrl(settings.logoUrl)}
                  alt={settings.appName || 'Logo'}
                  className="w-10 h-10 rounded-xl object-contain bg-white/10 p-1 shadow-lg shadow-indigo-500/25 ring-1 ring-white/15 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25 ring-1 ring-white/15 shrink-0">
                  <Building2 className="w-5 h-5 text-white" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-sm font-extrabold tracking-tight text-white font-display truncate">
                  {settings.appName || `${settings.companyName} CRM`}
                </h1>
                <p
                  title={settings.appDescription}
                  className="text-[11px] text-indigo-300 font-medium truncate"
                >
                  {settings.appDescription || 'Zarządzanie zgodami'}
                </p>
              </div>
            </div>
          </div>

          {/* Karta projektów */}
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 space-y-2.5 backdrop-blur-sm">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span>Projekty ({projects.length})</span>
              <span className="text-emerald-400 tabular-nums">
                {consentPercent}% zgód
              </span>
            </div>

            <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                return (
                  <div
                    key={proj.id}
                    className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-xs transition ${
                      isActive
                        ? 'bg-indigo-600/90 text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveProjectId(proj.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <p className="font-semibold truncate">{proj.name}</p>
                      <p
                        className={`text-[10px] truncate ${
                          isActive ? 'text-indigo-200' : 'text-slate-400'
                        }`}
                      >
                        {proj.precinct} • {proj.investor}
                      </p>
                    </button>
                    {canManageProjects && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setProjectModalState({ mode: 'edit', project: proj })
                          }
                          className={`p-1 rounded-lg transition ${
                            isActive
                              ? 'text-indigo-200 hover:text-white hover:bg-white/15'
                              : 'text-slate-500 opacity-0 group-hover:opacity-100 hover:text-indigo-300 hover:bg-white/10'
                          }`}
                          title={`Edytuj projekt ${proj.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setProjectToDelete(proj)}
                            className={`p-1 rounded-lg transition ${
                              isActive
                                ? 'text-indigo-200 hover:text-white hover:bg-white/15'
                                : 'text-slate-500 opacity-0 group-hover:opacity-100 hover:text-rose-300 hover:bg-rose-500/20'
                            }`}
                            title={`Usuń projekt ${proj.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {canManageProjects && (
              <button
                type="button"
                onClick={() => setProjectModalState({ mode: 'create' })}
                className="w-full py-1.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-indigo-200 flex items-center justify-center gap-1.5 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Dodaj projekt
              </button>
            )}

            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-400 transition-all duration-300"
                style={{ width: `${consentPercent}%` }}
              />
            </div>
          </div>

          {/* Nawigacja główna */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
              Nawigacja
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => setMainSection('crm')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'crm'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-4 h-4 shrink-0" />
                  Działki CRM
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/15">
                  {projectPlots.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMainSection('owners')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'owners'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Users className="w-4 h-4 shrink-0" />
                  Właściciele
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMainSection('map')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'map'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <MapIcon className="w-4 h-4 shrink-0" />
                  Mapa działek
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/25 text-cyan-200">
                  G2
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMainSection('trips')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'trips'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 shrink-0" />
                  Wyjazdy i Kalendarz
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200">
                  {trips.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMainSection('stats')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'stats'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  Statystyki
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMainSection('reports')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'reports'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <FileBarChart2 className="w-4 h-4 shrink-0" />
                  Raporty
                </span>
              </button>
              {canManageProjects && (
                <button
                  type="button"
                  onClick={() => setMainSection('trash')}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                    mainSection === 'trash'
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-600/25 ring-1 ring-rose-400/40'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Trash2 className="w-4 h-4 shrink-0" />
                    Kosz
                  </span>
                  {trashedPlots.length > 0 && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/30 text-rose-100">
                      {trashedPlots.length}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMainSection('settings')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all ${
                  mainSection === 'settings'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Settings className="w-4 h-4 shrink-0" />
                  Ustawienia
                </span>
              </button>
            </div>
          </div>

          {mainSection === 'crm' && (
            <button
              type="button"
              onClick={() => setShowMobileView((v) => !v)}
              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-all border ${
                showMobileView
                  ? 'bg-emerald-600 text-white border-emerald-400/40 shadow-md shadow-emerald-600/20'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 shrink-0" />
                Widok mobilny
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/15">
                {showMobileView ? 'Wł.' : 'Wył.'}
              </span>
            </button>
          )}

          {/* Konsola IT (tylko dla roli IT) */}
          {currentUser.role === 'IT' && mainSection === 'crm' && (
            <div className="space-y-1.5 hidden lg:block">
              <button
                type="button"
                onClick={() =>
                  setItTab(itTab === 'projects' ? 'users' : 'projects')
                }
                className="w-full px-3 py-2 rounded-xl bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/25 text-xs font-semibold text-purple-200 flex items-center justify-between transition"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-purple-300" />
                  Konsola IT
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/30 text-purple-100">
                  {itTab === 'projects' ? 'Otwórz' : 'Działki'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Dolna karta aktualnego użytkownika (bez przełącznika ról demo) */}
        <div className="relative p-4 border-t border-white/10 bg-slate-950/60">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-xs font-extrabold text-white shrink-0 ring-2 ring-white/10">
                {currentUser.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {currentUser.name}
                </p>
                <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-[10px] font-bold text-indigo-200">
                  {settings.roleLabels?.[currentUser.role] || currentUser.role}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white transition"
              title="Wyloguj się"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Główny obszar roboczy */}
      <main className="no-print flex-1 min-w-0 p-4 sm:p-6 lg:p-8 pb-24 max-w-[1440px]">
        {errorBanner && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="p-1 rounded-lg hover:bg-rose-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {currentUser.mustChangePassword && mainSection !== 'settings' && (
          <div className="mb-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2 shadow-soft">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>
                Administrator zresetował Twoje hasło. Zmień hasło na własne w
                Ustawieniach konta.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMainSection('settings')}
              className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition"
            >
              Przejdź do zmiany hasła
            </button>
          </div>
        )}

        {mainSection === 'settings' ? (
          <SettingsView
            settings={settings}
            currentUser={currentUser}
            canEditSystemSettings={canManageProjects}
            onSaveSettings={async (next) => {
              const res = await api.settings.update(next);
              setSettings(res.settings);
            }}
            onPasswordChanged={handleLogout}
            onTwoFactorChanged={(enabled) => {
              setCurrentUser((prev) =>
                prev ? { ...prev, twoFactorEnabled: enabled } : prev
              );
              if (currentUser.role === 'IT') {
                refreshAll();
              }
            }}
          />
        ) : mainSection === 'owners' && activeProject ? (
          <OwnersGroupView
            activeProject={activeProject}
            projectPlots={projectPlots}
            onOpenPlot={(plotId) => {
              setSelectedPlotId(plotId);
              setMainSection('crm');
            }}
          />
        ) : mainSection === 'trash' && canManageProjects ? (
          <TrashView
            plots={trashedPlots}
            onRestore={handleRestorePlotFromTrash}
            onPermanentDelete={handlePermanentDeleteFromTrash}
          />
        ) : mainSection === 'stats' ? (
          <TeamStatsView
            projects={projects}
            plots={plots}
            trips={trips}
            slaThresholds={slaThresholds}
            roleLabels={settings.roleLabels}
          />
        ) : mainSection === 'reports' ? (
          <ReportsView
            projects={projects}
            plots={plots}
            trips={trips}
            csvSeparator={settings.csvSeparator}
            onOpenPlot={(projectId, plotId) => {
              setActiveProjectId(projectId);
              setSelectedPlotId(plotId);
              setMainSection('crm');
            }}
          />
        ) : mainSection === 'map' && activeProject ? (
          <PlotsMapView
            activeProject={activeProject}
            projectPlots={projectPlots}
            canCreatePlot={canManageProjects}
            slaThresholds={slaThresholds}
            onOpenPlot={(plotId) => {
              setSelectedPlotId(plotId);
              setMainSection('crm');
            }}
            onAddPlotFromUldk={handleAddPlotFromUldk}
          />
        ) : mainSection === 'trips' ? (
          <TripsCalendarView
            projects={projects}
            plots={plots}
            trips={trips}
            activeProjectId={activeProjectId}
            currentUser={currentUser}
            defaultWeatherCity={settings.defaultWeatherCity}
            onCreateTrip={handleCreateTrip}
            onDeleteTrip={handleDeleteTrip}
          />
        ) : currentUser.role === 'IT' ? (
          <ITConsole
            activeTab={itTab}
            onTabChange={setItTab}
            users={users}
            currentUserId={currentUser.id}
            auditLogs={auditLogs}
            allowedDomain={settings.allowedDomain}
            settings={settings}
            onSaveSettings={async (next) => {
              const res = await api.settings.update(next);
              setSettings(res.settings);
              await refreshAll();
            }}
            onUploadLogo={async (file) => {
              const res = await api.settings.uploadLogo(file);
              setSettings(res.settings);
              await refreshAll();
              return res.logoUrl;
            }}
            onApproveUser={async (userId, role) => {
              try {
                const res = await api.users.approve(userId, role);
                await refreshAll();
                return res;
              } catch (err) {
                showError(err, 'Nie udało się zatwierdzić użytkownika.');
              }
            }}
            onRejectUser={async (userId) => {
              try {
                await api.users.reject(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się odrzucić wniosku.');
              }
            }}
            onChangeUserRole={async (userId, role: Role) => {
              try {
                await api.users.changeRole(userId, role);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się zmienić roli użytkownika.');
              }
            }}
            onResetUserPassword={async (userId, payload) => {
              try {
                const res = await api.users.resetPassword(userId, payload);
                await refreshAll();
                return res;
              } catch (err) {
                showError(err, 'Nie udało się zresetować hasła użytkownika.');
              }
            }}
            onClearUserPassword={async (userId) => {
              try {
                await api.users.clearPassword(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się unieważnić hasła użytkownika.');
              }
            }}
            onSuspendUser={async (userId) => {
              try {
                await api.users.suspend(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się zablokować konta użytkownika.');
              }
            }}
            onActivateUser={async (userId) => {
              try {
                await api.users.activate(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się odblokować konta użytkownika.');
              }
            }}
            onResetUser2fa={async (userId) => {
              try {
                await api.users.reset2fa(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się wyłączyć 2FA użytkownika.');
              }
            }}
            onDeleteUser={async (userId) => {
              try {
                await api.users.remove(userId);
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się usunąć użytkownika.');
              }
            }}
            onExportAuditLogsCsv={async () => {
              try {
                const blob = await api.auditLogs.exportCsvBlob();
                triggerBlobDownload(blob, 'crm-zgody-audit-logs.csv');
                await refreshAll();
              } catch (err) {
                showError(err, 'Nie udało się wyeksportować Audit Loga.');
              }
            }}
          >
            {crmWorkspace}
          </ITConsole>
        ) : (
          crmWorkspace
        )}
      </main>

      {/* Modale */}
      {printPlot && activeProject && (
        <StatementModal
          plot={printPlot}
          project={activeProject}
          companyName={settings.companyName}
          onClose={() => setPrintPlot(null)}
        />
      )}

      {showImportModal && activeProject && (
        <ImportModal
          activeProject={activeProject}
          onClose={() => setShowImportModal(false)}
          onImport={handleImportCsvPlots}
        />
      )}

      {showNewPlotModal && activeProject && (
        <NewPlotModal
          activeProject={activeProject}
          onClose={() => setShowNewPlotModal(false)}
          onCreatePlot={async (payload) => {
            try {
              const res = await api.plots.create(payload);
              await refreshPlots();
              setSelectedPlotId(res.plot.id);
            } catch (err) {
              showError(err, 'Nie udało się utworzyć działki.');
              throw err;
            }
          }}
        />
      )}

      {projectModalState && (
        <ProjectModal
          mode={projectModalState.mode}
          initialProject={
            projectModalState.mode === 'edit'
              ? projectModalState.project
              : null
          }
          defaultInvestor={settings.defaultInvestor}
          onClose={() => setProjectModalState(null)}
          onSave={handleSaveProject}
        />
      )}

      {projectToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Usunąć projekt „{projectToDelete.name}”?
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Usunięcie projektu spowoduje trwałe usunięcie przypisanych do
                  niego działek i wyjazdów z bazy danych oraz zapisze zdarzenie
                  w Audit Logu.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProjectToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProject}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold"
              >
                Usuń projekt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
