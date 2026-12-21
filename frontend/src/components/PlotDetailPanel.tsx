import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  FileText,
  History,
  Image as ImageIcon,
  Mail,
  MapPin,
  MessageSquare,
  Minus,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  Send,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  DesignerOption,
  HistoryType,
  MailStatus,
  Plot,
  PlotPriority,
  PlotStatus,
  Project,
  Role,
  RoleLabels,
  UserAccount,
} from '../types/crm';
import {
  ALL_PLOT_STATUSES,
  formatShortDate,
  getGeoportalUrl,
  getPlotConsentStats,
  getPlotSlaAlerts,
  getPlotTripsCount,
  MAIL_STATUS_LABELS,
  openPlotInGoogleMaps,
  sanitizePhoneForTel,
  SlaThresholds,
} from '../utils/crmHelpers';
import {
  loadMessageTemplates,
  MessageTemplate,
  renderMessageTemplate,
} from '../utils/templates';

interface PlotDetailPanelProps {
  plot: Plot;
  project: Project;
  currentUser: UserAccount;
  designers?: DesignerOption[];
  companyName?: string;
  roleLabels?: RoleLabels;
  slaThresholds?: SlaThresholds;
  onClose: () => void;
  onChangePlotStatus: (plotId: string, status: PlotStatus) => Promise<void>;
  onUpdatePlot?: (
    plotId: string,
    data: {
      number?: string;
      teryt?: string;
      locality?: string;
      address?: string;
      importance?: 'P1' | 'P3';
      priority?: PlotPriority;
      isBlocked?: boolean;
    }
  ) => Promise<void>;
  onDeletePlot?: (plotId: string) => Promise<void>;
  onAdjustTrips: (plotId: string, delta: number) => Promise<void>;
  onAddOwner: (
    plotId: string,
    owner: { name: string; phone: string; address?: string; share: string }
  ) => Promise<void>;
  onUpdateOwner?: (
    plotId: string,
    ownerId: string,
    data: {
      name?: string;
      phone?: string;
      address?: string;
      share?: string;
      status?: PlotStatus;
    }
  ) => Promise<void>;
  onUpdateOwnerStatus: (
    plotId: string,
    ownerId: string,
    status: PlotStatus
  ) => Promise<void>;
  onDeleteOwner: (plotId: string, ownerId: string) => Promise<void>;
  onAddNote: (
    plotId: string,
    type: HistoryType,
    content: string
  ) => Promise<void>;
  onDeleteNote: (plotId: string, noteId: string) => Promise<void>;
  onAddShipment: (plotId: string) => Promise<void>;
  onUpdateShipment: (
    plotId: string,
    shipmentId: string,
    data: { status?: MailStatus; sentDate2?: string | null }
  ) => Promise<void>;
  onDeleteShipment: (plotId: string, shipmentId: string) => Promise<void>;
  onAddDesignerTask: (
    plotId: string,
    question: string,
    assignedToId?: string | null
  ) => Promise<void>;
  onResolveDesignerTask: (
    plotId: string,
    taskId: string,
    resolution: string
  ) => Promise<void>;
  onDeleteDesignerTask?: (plotId: string, taskId: string) => Promise<void>;
  onUploadAttachment: (plotId: string, file: File) => Promise<void>;
  onDownloadAttachment: (attachmentId: string, filename: string) => Promise<void>;
  onDeleteAttachment: (plotId: string, attachmentId: string) => Promise<void>;
  onOpenStatement: (plot: Plot) => void;
}

type DetailTab =
  | 'owners'
  | 'history'
  | 'mail'
  | 'designer'
  | 'attachments'
  | 'templates';

export const PlotDetailPanel: React.FC<PlotDetailPanelProps> = ({
  plot,
  project,
  currentUser,
  designers = [],
  companyName = 'Przykładowa Firma Sp. z o.o.',
  roleLabels: _roleLabels,
  slaThresholds,
  onClose,
  onChangePlotStatus,
  onUpdatePlot,
  onDeletePlot,
  onAdjustTrips,
  onAddOwner,
  onUpdateOwner,
  onUpdateOwnerStatus,
  onDeleteOwner,
  onAddNote,
  onDeleteNote,
  onAddShipment,
  onUpdateShipment,
  onDeleteShipment,
  onAddDesignerTask,
  onResolveDesignerTask,
  onDeleteDesignerTask,
  onUploadAttachment,
  onDownloadAttachment,
  onDeleteAttachment,
  onOpenStatement,
}) => {
  const [tab, setTab] = useState<DetailTab>('owners');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newOwnerAddress, setNewOwnerAddress] = useState('');
  const [newOwnerShare, setNewOwnerShare] = useState('1/1');
  const [editingOwnerId, setEditingOwnerId] = useState<string | null>(null);
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editOwnerPhone, setEditOwnerPhone] = useState('');
  const [editOwnerAddress, setEditOwnerAddress] = useState('');
  const [editOwnerShare, setEditOwnerShare] = useState('1/1');
  const [isSavingOwner, setIsSavingOwner] = useState(false);

  const [noteText, setNoteText] = useState('');
  const defaultNoteType: HistoryType =
    currentUser.role === 'TEREN'
      ? 'WIZYTA'
      : currentUser.role === 'PROJEKTANT'
      ? 'PROJEKTANT'
      : currentUser.role === 'ASYSTENT'
      ? 'ASYSTENT'
      : 'PMO';

  const [newQuestion, setNewQuestion] = useState('');
  const [selectedDesignerId, setSelectedDesignerId] = useState<string>(
    plot.assignedDesignerId || ''
  );
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);

  // Edycja i usuwanie działki (PMO / IT)
  const [editingPlot, setEditingPlot] = useState(false);
  const [editNumber, setEditNumber] = useState(plot.number);
  const [editTeryt, setEditTeryt] = useState(plot.teryt || '');
  const [editLocality, setEditLocality] = useState(plot.locality || '');
  const [editAddress, setEditAddress] = useState(plot.address || '');
  const [editImportance, setEditImportance] = useState<'P1' | 'P3'>(
    plot.importance
  );
  const [editPriority, setEditPriority] = useState<PlotPriority>(plot.priority);
  const [editBlocked, setEditBlocked] = useState(plot.isBlocked);
  const [savingPlotEdit, setSavingPlotEdit] = useState(false);
  const [confirmDeletePlot, setConfirmDeletePlot] = useState(false);
  const [deletingPlot, setDeletingPlot] = useState(false);

  useEffect(() => {
    setEditingPlot(false);
    setConfirmDeletePlot(false);
    setEditNumber(plot.number);
    setEditTeryt(plot.teryt || '');
    setEditLocality(plot.locality || '');
    setEditAddress(plot.address || '');
    setSelectedDesignerId(plot.assignedDesignerId || '');
    setEditImportance(plot.importance);
    setEditPriority(plot.priority);
    setEditBlocked(plot.isBlocked);
  }, [
    plot.id,
    plot.number,
    plot.teryt,
    plot.locality,
    plot.address,
    plot.assignedDesignerId,
    plot.importance,
    plot.priority,
    plot.isBlocked,
  ]);

  // Szablony SMS / E-mail
  const [templates] = useState<MessageTemplate[]>(() => loadMessageTemplates());
  const [selectedTplId, setSelectedTplId] = useState<string>(
    () => loadMessageTemplates()[0]?.id || ''
  );
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(
    () => plot.owners[0]?.id || ''
  );
  const [renderedSubject, setRenderedSubject] = useState('');
  const [renderedBody, setRenderedBody] = useState('');
  const [copiedTpl, setCopiedTpl] = useState(false);

  const activeOwner =
    plot.owners.find((o) => o.id === selectedOwnerId) || plot.owners[0] || null;
  const activeTemplate =
    templates.find((t) => t.id === selectedTplId) || templates[0] || null;

  useEffect(() => {
    setSelectedOwnerId(plot.owners[0]?.id || '');
  }, [plot.id, plot.owners]);

  useEffect(() => {
    setEditingOwnerId(null);
  }, [plot.id]);

  useEffect(() => {
    if (!activeTemplate) return;
    const vars = {
      wlasciciel: activeOwner?.name || 'Właściciel',
      dzialka: plot.number,
      obreb: project.precinct,
      inwestor: project.investor,
      firma: companyName,
      telefon: activeOwner?.phone || '—',
    };
    setRenderedSubject(
      activeTemplate.subject
        ? renderMessageTemplate(activeTemplate.subject, vars)
        : ''
    );
    setRenderedBody(renderMessageTemplate(activeTemplate.body, vars));
    setCopiedTpl(false);
  }, [
    activeTemplate,
    activeOwner,
    plot.number,
    project.precinct,
    project.investor,
    companyName,
  ]);

  const stats = getPlotConsentStats(plot);
  const alerts = getPlotSlaAlerts(plot, slaThresholds);
  const tripsCount = getPlotTripsCount(plot);
  const canEditAndDeletePlot =
    currentUser.role === 'PMO' || currentUser.role === 'IT';
  const canEditOwnerStatus = currentUser.role !== 'PROJEKTANT';
  const canManageOwners =
    currentUser.role === 'PMO' ||
    currentUser.role === 'ASYSTENT' ||
    currentUser.role === 'IT';
  const canDeleteOwnersAndMail =
    currentUser.role === 'PMO' || currentUser.role === 'IT';
  const canManageMail =
    currentUser.role === 'PMO' ||
    currentUser.role === 'ASYSTENT' ||
    currentUser.role === 'IT';
  const canResolveDesigner =
    currentUser.role === 'PROJEKTANT' || currentUser.role === 'IT';

  const canDeleteNote = (authorRole: Role, authorId?: string | null) => {
    if (currentUser.role === 'PMO' || currentUser.role === 'IT') return true;
    return authorId === currentUser.id && authorRole === currentUser.role;
  };

  const canDeleteAttachment = (uploadedById?: string | null) => {
    if (currentUser.role === 'PMO' || currentUser.role === 'IT') return true;
    return uploadedById === currentUser.id;
  };

  const handleOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOwnerName.trim()) return;
    await onAddOwner(plot.id, {
      name: newOwnerName.trim(),
      phone: newOwnerPhone.trim(),
      address: newOwnerAddress.trim(),
      share: newOwnerShare.trim() || '1/1',
    });
    setNewOwnerName('');
    setNewOwnerPhone('');
    setNewOwnerAddress('');
    setNewOwnerShare('1/1');
  };

  const startEditOwner = (owner: Plot['owners'][number]) => {
    setEditingOwnerId(owner.id);
    setEditOwnerName(owner.name);
    setEditOwnerPhone(owner.phone || '');
    setEditOwnerAddress(owner.address || '');
    setEditOwnerShare(owner.share || '1/1');
  };

  const handleSaveOwnerEdit = async (e: React.FormEvent, ownerId: string) => {
    e.preventDefault();
    if (!onUpdateOwner || !editOwnerName.trim()) return;
    setIsSavingOwner(true);
    try {
      await onUpdateOwner(plot.id, ownerId, {
        name: editOwnerName.trim(),
        phone: editOwnerPhone.trim(),
        address: editOwnerAddress.trim(),
        share: editOwnerShare.trim() || '1/1',
      });
      setEditingOwnerId(null);
    } finally {
      setIsSavingOwner(false);
    }
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await onAddNote(plot.id, defaultNoteType, noteText.trim());
    setNoteText('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadAttachment(plot.id, file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xl overflow-hidden flex flex-col">
      {/* Nagłówek karty */}
      <div className="px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-extrabold font-display">
              Działka nr {plot.number}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white/10 text-indigo-200 border border-white/10">
              {plot.importance}
            </span>
            {plot.isBlocked && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-400/30">
                Zablokowana
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300 mt-0.5">
            Obręb {project.precinct}{' '}
            <span className="text-slate-500 mx-1">•</span> TERYT:{' '}
            <span className="font-mono">{plot.teryt || '—'}</span>{' '}
            <span className="text-slate-500 mx-1">•</span> {project.investor}
          </p>
          {(plot.locality || plot.address || plot.assignedDesignerName) && (
            <p className="text-[11px] text-indigo-200/90 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {(plot.locality || plot.address) && (
                <span>
                  Adres:{' '}
                  <strong className="text-white">
                    {[plot.locality, plot.address].filter(Boolean).join(', ')}
                  </strong>
                </span>
              )}
              {plot.assignedDesignerName && (
                <span>
                  • Projektant:{' '}
                  <strong className="text-purple-200">
                    {plot.assignedDesignerName}
                  </strong>
                </span>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={getGeoportalUrl(plot, project)}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Compass className="w-3.5 h-3.5" />
            Geoportal
          </a>
          <button
            type="button"
            onClick={() => openPlotInGoogleMaps(plot, project)}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition"
            title="Otwórz lokalizację działki w Google Maps (na podstawie TERYT lub adresu)"
          >
            <MapPin className="w-3.5 h-3.5 text-emerald-300" />
            Mapa
          </button>
          <button
            type="button"
            onClick={() => onOpenStatement(plot)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Drukuj Oświadczenie A4
          </button>
          {canEditAndDeletePlot && onUpdatePlot && (
            <button
              type="button"
              onClick={() => {
                setEditingPlot((v) => !v);
                setConfirmDeletePlot(false);
              }}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition"
              title="Edytuj dane działki"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edytuj działkę
            </button>
          )}
          {canEditAndDeletePlot && onDeletePlot && (
            <button
              type="button"
              onClick={() => {
                setConfirmDeletePlot((v) => !v);
                setEditingPlot(false);
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-rose-200 text-xs font-semibold flex items-center gap-1.5 transition"
              title="Usuń działkę"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Usuń działkę
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 transition"
            title="Zamknij kartę"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Formularz edycji działki (PMO / IT) */}
      {canEditAndDeletePlot && editingPlot && onUpdatePlot && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editNumber.trim()) return;
            setSavingPlotEdit(true);
            try {
              await onUpdatePlot(plot.id, {
                number: editNumber.trim(),
                teryt: editTeryt.trim(),
                locality: editLocality.trim(),
                address: editAddress.trim(),
                importance: editImportance,
                priority: editPriority,
                isBlocked: editBlocked,
              });
              setEditingPlot(false);
            } finally {
              setSavingPlotEdit(false);
            }
          }}
          className="px-6 py-4 bg-indigo-50/70 border-b border-indigo-200 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
              Edycja parametrów działki
            </h3>
            <button
              type="button"
              onClick={() => setEditingPlot(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Anuluj
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Numer działki
              </label>
              <input
                type="text"
                required
                value={editNumber}
                onChange={(e) => setEditNumber(e.target.value)}
                className="w-full min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              />
            </div>
            <div className="sm:col-span-8 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Kod TERYT
              </label>
              <input
                type="text"
                value={editTeryt}
                onChange={(e) => setEditTeryt(e.target.value)}
                placeholder="np. 021202_5.0001.123"
                className="w-full min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-6 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Miejscowość (opcjonalnie)
              </label>
              <input
                type="text"
                value={editLocality}
                onChange={(e) => setEditLocality(e.target.value)}
                placeholder="np. Krzyżanowice"
                className="w-full min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-6 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Adres (opcjonalnie)
              </label>
              <input
                type="text"
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                placeholder="np. ul. Polna 12"
                className="w-full min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-3 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Ważność
              </label>
              <select
                value={editImportance}
                onChange={(e) =>
                  setEditImportance(e.target.value as 'P1' | 'P3')
                }
                className="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="P1">P1</option>
                <option value="P3">P3</option>
              </select>
            </div>
            <div className="sm:col-span-4 min-w-0">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Priorytet
              </label>
              <select
                value={editPriority}
                onChange={(e) =>
                  setEditPriority(e.target.value as PlotPriority)
                }
                className="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="LOW">Niski</option>
                <option value="NORMAL">Normalny</option>
                <option value="HIGH">Wysoki</option>
              </select>
            </div>
            <div className="sm:col-span-5 min-w-0 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editBlocked}
                  onChange={(e) => setEditBlocked(e.target.checked)}
                  className="rounded border-slate-300 text-rose-600"
                />
                Zablokowana
              </label>
              <button
                type="submit"
                disabled={savingPlotEdit}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold shrink-0"
              >
                {savingPlotEdit ? 'Zapisywanie...' : 'Zapisz'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Potwierdzenie usunięcia działki (PMO / IT) */}
      {canEditAndDeletePlot && confirmDeletePlot && onDeletePlot && (
        <div className="px-6 py-3.5 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              Czy na pewno chcesz usunąć działkę nr{' '}
              <strong>{plot.number}</strong>? Usunięci zostaną też jej
              właściciele, notatki i załączniki.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeletePlot(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Anuluj
            </button>
            <button
              type="button"
              disabled={deletingPlot}
              onClick={async () => {
                setDeletingPlot(true);
                try {
                  await onDeletePlot(plot.id);
                } finally {
                  setDeletingPlot(false);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {deletingPlot ? 'Usuwanie...' : 'Tak, usuń działkę'}
            </button>
          </div>
        </div>
      )}

      {/* Pasek statusu, zgód, wyjazdów i alertów SLA */}
      <div className="px-6 py-3.5 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <span className="block text-[11px] font-semibold text-slate-500">
              Status działki
            </span>
            <select
              value={plot.status}
              disabled={plot.isBlocked}
              onChange={(e) =>
                onChangePlotStatus(plot.id, e.target.value as PlotStatus)
              }
              className="mt-0.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-60"
            >
              {ALL_PLOT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-[11px] font-semibold text-slate-500">
              Zgody właścicieli
            </span>
            <span className="text-sm font-bold text-slate-900">
              {stats.consentedCount}/{stats.totalOwners} ({stats.percent}%)
            </span>
          </div>

          <div>
            <span className="block text-[11px] font-semibold text-slate-500">
              Zintegrowany licznik wyjazdów
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-sm font-bold text-slate-900">
                {tripsCount}
              </span>
              {canManageOwners && (
                <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onAdjustTrips(plot.id, -1)}
                    className="px-1.5 py-1 hover:bg-slate-100 text-slate-700"
                    title="Korekta -1"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAdjustTrips(plot.id, 1)}
                    className="px-1.5 py-1 hover:bg-slate-100 text-slate-700 border-l border-slate-200"
                    title="Korekta +1"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {alerts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {alerts.map((a) => (
              <span
                key={a.code}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-700"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {a.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Zakładki */}
      <div className="px-6 pt-3 border-b border-slate-200 flex flex-wrap gap-1.5 bg-white">
        {[
          {
            id: 'owners' as DetailTab,
            label: `Właściciele (${plot.owners.length})`,
          },
          {
            id: 'history' as DetailTab,
            label: `Historia i Notatki (${plot.notes.length})`,
            icon: History,
          },
          {
            id: 'mail' as DetailTab,
            label: `Poczta (${plot.shipments.length})`,
            icon: Mail,
          },
          {
            id: 'designer' as DetailTab,
            label: `Projektant (${
              plot.designerTasks.filter((t) => t.status === 'OPEN').length
            })`,
            icon: Wrench,
          },
          {
            id: 'attachments' as DetailTab,
            label: `Załączniki (${plot.attachments.length})`,
            icon: Paperclip,
          },
          {
            id: 'templates' as DetailTab,
            label: 'SMS / E-mail',
            icon: MessageSquare,
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl border-b-2 transition flex items-center gap-1.5 ${
              tab === item.id
                ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.icon && <item.icon className="w-3.5 h-3.5" />}
            {item.label}
          </button>
        ))}
      </div>

      {/* Zawartość zakładki */}
      <div className="p-6 space-y-5">
        {tab === 'owners' && (
          <div className="space-y-4">
            <div className="space-y-2">
              {plot.owners.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Brak przypisanych właścicieli dla tej działki.
                </p>
              ) : (
                plot.owners.map((owner) => {
                  const tel = sanitizePhoneForTel(owner.phone);
                  const isEditing = editingOwnerId === owner.id;

                  if (isEditing) {
                    return (
                      <form
                        key={owner.id}
                        onSubmit={(e) => handleSaveOwnerEdit(e, owner.id)}
                        className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            required
                            value={editOwnerName}
                            onChange={(e) => setEditOwnerName(e.target.value)}
                            placeholder="Imię i nazwisko *"
                            className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={editOwnerPhone}
                            onChange={(e) => setEditOwnerPhone(e.target.value)}
                            placeholder="Telefon"
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={editOwnerShare}
                            onChange={(e) => setEditOwnerShare(e.target.value)}
                            placeholder="Udział (np. 1/2)"
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                          />
                        </div>
                        <input
                          type="text"
                          value={editOwnerAddress}
                          onChange={(e) => setEditOwnerAddress(e.target.value)}
                          placeholder="Adres zamieszkania (opcjonalnie)"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingOwnerId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                          >
                            Anuluj
                          </button>
                          <button
                            type="submit"
                            disabled={isSavingOwner}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold"
                          >
                            {isSavingOwner ? 'Zapisywanie...' : 'Zapisz'}
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={owner.id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">
                          {owner.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Udział: <strong>{owner.share}</strong> • Tel:{' '}
                          {owner.phone || 'Brak telefonu'}
                        </p>
                        {owner.address && (
                          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{owner.address}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {tel ? (
                          <a
                            href={`tel:${tel}`}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            Zadzwoń
                          </a>
                        ) : (
                          <span className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-500 text-xs font-medium">
                            Brak tel.
                          </span>
                        )}

                        <select
                          value={owner.status}
                          disabled={plot.isBlocked || !canEditOwnerStatus}
                          onChange={(e) =>
                            onUpdateOwnerStatus(
                              plot.id,
                              owner.id,
                              e.target.value as PlotStatus
                            )
                          }
                          className="text-xs font-semibold rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                        >
                          <option value="W biurze">W biurze</option>
                          <option value="W terenie">W terenie</option>
                          <option value="Zgoda">Zgoda</option>
                          <option value="Odmowa">Odmowa</option>
                        </select>

                        {canManageOwners && onUpdateOwner && !plot.isBlocked && (
                          <button
                            type="button"
                            onClick={() => startEditOwner(owner)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                            title="Edytuj właściciela"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}

                        {canDeleteOwnersAndMail && (
                          <button
                            type="button"
                            onClick={() => onDeleteOwner(plot.id, owner.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            title="Usuń właściciela"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {canManageOwners && (
              <form
                onSubmit={handleOwnerSubmit}
                className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-3"
              >
                <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-indigo-600" />
                  Dodaj współwłaściciela
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={newOwnerName}
                    onChange={(e) => setNewOwnerName(e.target.value)}
                    placeholder="Imię i nazwisko *"
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                  <input
                    type="text"
                    value={newOwnerPhone}
                    onChange={(e) => setNewOwnerPhone(e.target.value)}
                    placeholder="Telefon"
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                  <input
                    type="text"
                    value={newOwnerShare}
                    onChange={(e) => setNewOwnerShare(e.target.value)}
                    placeholder="Udział (np. 1/2)"
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                </div>
                <input
                  type="text"
                  value={newOwnerAddress}
                  onChange={(e) => setNewOwnerAddress(e.target.value)}
                  placeholder="Adres zamieszkania (opcjonalnie)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                  >
                    Dodaj właściciela
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-4">
            <form onSubmit={handleNoteSubmit} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 shrink-0">
                  {currentUser.name}
                </span>
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={
                    currentUser.role === 'TEREN'
                      ? 'Dodaj notatkę „Wizyta w terenie”...'
                      : 'Dodaj wpis do historii działki...'
                  }
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  Zapisz notatkę
                </button>
              </div>
            </form>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {plot.notes.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-800">
                        {entry.authorName}
                      </span>
                      <span>wpisał notatkę</span>
                      <span>• {formatShortDate(entry.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-800 mt-1.5">
                      {entry.content}
                    </p>
                  </div>

                  {canDeleteNote(entry.authorRole, entry.authorId) && (
                    <button
                      type="button"
                      onClick={() => onDeleteNote(plot.id, entry.id)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title="Usuń notatkę"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'mail' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-600">
                Śledzenie przesyłek poleconych i ponowień (Data poczty 2).
              </p>
              {canManageMail && (
                <button
                  type="button"
                  onClick={() => onAddShipment(plot.id)}
                  className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Dodaj wysyłkę pocztową
                </button>
              )}
            </div>

            {plot.shipments.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Brak zarejestrowanych przesyłek pocztowych dla tej działki.
              </p>
            ) : (
              <div className="space-y-2.5">
                {plot.shipments.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Przesyłka — {MAIL_STATUS_LABELS[m.status]}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Wysłano:{' '}
                        <strong>{formatShortDate(m.sentDate1)}</strong>
                        {m.sentDate2 && (
                          <>
                            {' '}
                            • Data poczty 2 (Ponowienie):{' '}
                            <strong>{formatShortDate(m.sentDate2)}</strong>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        disabled={!canManageMail}
                        value={m.status}
                        onChange={(e) =>
                          onUpdateShipment(plot.id, m.id, {
                            status: e.target.value as MailStatus,
                          })
                        }
                        className="text-xs font-semibold rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="WYSLANO">Wysłano</option>
                        <option value="AWIZOWANO">Awizowano</option>
                        <option value="ODEBRANO">Odebrano</option>
                        <option value="ZWROT">Zwrot</option>
                      </select>

                      {canManageMail && (
                        <>
                          <input
                            type="date"
                            value={m.sentDate2 ? m.sentDate2.slice(0, 10) : ''}
                            onChange={(e) =>
                              onUpdateShipment(plot.id, m.id, {
                                sentDate2: e.target.value || null,
                              })
                            }
                            title="Data poczty 2 (Ponowienie)"
                            className="text-xs rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                          />
                          {canDeleteOwnersAndMail && (
                            <button
                              type="button"
                              onClick={() => onDeleteShipment(plot.id, m.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="Usuń przesyłkę"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'designer' && (
          <div className="space-y-4">
            {canManageOwners && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newQuestion.trim()) return;
                  await onAddDesignerTask(
                    plot.id,
                    newQuestion.trim(),
                    selectedDesignerId || null
                  );
                  setNewQuestion('');
                }}
                className="space-y-2.5 p-3.5 rounded-xl bg-purple-50/60 border border-purple-200/80"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-7">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Wybierz projektanta (rola Projektant)
                    </label>
                    <select
                      value={selectedDesignerId}
                      onChange={(e) => setSelectedDesignerId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
                    >
                      <option value="">Dowolny projektant (ogólne)</option>
                      {designers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.email})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-5 sm:self-end flex justify-end">
                    <button
                      type="submit"
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold transition"
                    >
                      Zleć Projektantowi
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Komentarz / opis zlecenia
                  </label>
                  <textarea
                    rows={2}
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                    placeholder="Wpisz komentarz, zlecenie lub pytanie do Projektanta..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs resize-y"
                  />
                </div>
              </form>
            )}

            {plot.designerTasks.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Brak zadań projektowych dla tej działki.
              </p>
            ) : (
              <div className="space-y-3">
                {plot.designerTasks.map((t) => (
                  <div
                    key={t.id}
                    className={`p-4 rounded-xl border ${
                      t.status === 'OPEN'
                        ? 'bg-purple-50/70 border-purple-200'
                        : 'bg-emerald-50/60 border-emerald-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Zgłosił: {t.createdByName}
                        {t.assignedToName ? ` • Do: ${t.assignedToName}` : ''} •{' '}
                        {formatShortDate(t.createdAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            t.status === 'OPEN'
                              ? 'bg-purple-200 text-purple-900'
                              : 'bg-emerald-200 text-emerald-900'
                          }`}
                        >
                          {t.status === 'OPEN' ? 'Otwarte' : 'Rozwiązane'}
                        </span>
                        {onDeleteDesignerTask &&
                          (currentUser.role === 'PMO' ||
                            currentUser.role === 'IT' ||
                            (currentUser.role === 'ASYSTENT' &&
                              t.createdById === currentUser.id)) && (
                            <button
                              type="button"
                              onClick={() => onDeleteDesignerTask(plot.id, t.id)}
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-100 transition"
                              title="Usuń zlecenie"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                    </div>
                    <p className="text-xs font-semibold text-slate-900 mt-1.5">
                      {t.question}
                    </p>

                    {t.status === 'RESOLVED' ? (
                      <div className="mt-2 pt-2 border-t border-emerald-200 text-xs text-emerald-900 flex items-start gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">
                            Odpowiedź ({t.resolvedByName || 'Projektant'},{' '}
                            {formatShortDate(t.resolvedAt)}):
                          </p>
                          <p>{t.resolution}</p>
                        </div>
                      </div>
                    ) : (
                      canResolveDesigner && (
                        <div className="mt-3 flex gap-2">
                          <input
                            type="text"
                            value={resolutions[t.id] || ''}
                            onChange={(e) =>
                              setResolutions((prev) => ({
                                ...prev,
                                [t.id]: e.target.value,
                              }))
                            }
                            placeholder="Wpisz odpowiedź projektanta..."
                            className="flex-1 px-3 py-1.5 rounded-lg border border-purple-300 bg-white text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const val = (resolutions[t.id] || '').trim();
                              if (!val) return;
                              await onResolveDesignerTask(plot.id, t.id, val);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            Odpowiedz / Rozwiąż zadanie
                          </button>
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'attachments' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70">
              <div>
                <p className="text-xs font-bold text-slate-800">
                  Repozytorium dokumentów działki (PDF / Zdjęcia)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Dodaj skan podpisanej zgody lub mapkę projektanta (max 15 MB).
                </p>
              </div>
              <label className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 shadow-sm transition">
                <Plus className="w-4 h-4" />
                {uploading ? 'Przesyłanie...' : 'Dodaj plik (PDF / JPG / PNG)'}
                <input
                  type="file"
                  disabled={uploading}
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {plot.attachments.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Brak załączników dla tej działki.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plot.attachments.map((att) => {
                  const isPdf = att.mimeType.includes('pdf');
                  return (
                    <div
                      key={att.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3 shadow-sm"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isPdf
                              ? 'bg-rose-50 text-rose-600'
                              : 'bg-sky-50 text-sky-600'
                          }`}
                        >
                          {isPdf ? (
                            <FileText className="w-5 h-5" />
                          ) : (
                            <ImageIcon className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {att.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {Math.max(1, Math.round(att.sizeBytes / 1024))} KB •{' '}
                            {formatShortDate(att.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onDownloadAttachment(att.id, att.name)}
                          className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                          title="Pobierz / Podgląd"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        {canDeleteAttachment(att.uploadedById) && (
                          <button
                            type="button"
                            onClick={() => onDeleteAttachment(plot.id, att.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            title="Usuń załącznik"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'templates' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Odbiorca (właściciel)
                </label>
                <select
                  value={activeOwner?.id || ''}
                  onChange={(e) => setSelectedOwnerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  {plot.owners.length === 0 ? (
                    <option value="">Brak właścicieli (użyj domyślnego)</option>
                  ) : (
                    plot.owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} {o.phone ? `(${o.phone})` : '(brak tel.)'}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Wybierz szablon
                </label>
                <select
                  value={activeTemplate?.id || ''}
                  onChange={(e) => setSelectedTplId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.channel}] {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeTemplate?.channel === 'EMAIL' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Temat wiadomości e-mail
                </label>
                <input
                  type="text"
                  value={renderedSubject}
                  onChange={(e) => setRenderedSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Podgląd wiadomości (możesz dopracować przed wysłaniem)
              </label>
              <textarea
                rows={6}
                value={renderedBody}
                onChange={(e) => setRenderedBody(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-800 leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const fullText = renderedSubject
                    ? `Temat: ${renderedSubject}\n\n${renderedBody}`
                    : renderedBody;
                  navigator.clipboard?.writeText(fullText);
                  setCopiedTpl(true);
                  setTimeout(() => setCopiedTpl(false), 1800);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedTpl ? 'Skopiowano!' : 'Kopiuj treść'}
              </button>

              <a
                href={`sms:${
                  activeOwner?.phone
                    ? sanitizePhoneForTel(activeOwner.phone)
                    : ''
                }?body=${encodeURIComponent(renderedBody)}`}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <Phone className="w-3.5 h-3.5" />
                Wyślij SMS
              </a>

              <a
                href={`mailto:?subject=${encodeURIComponent(
                  renderedSubject ||
                    `Działka nr ${plot.number} (${project.precinct})`
                )}&body=${encodeURIComponent(renderedBody)}`}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <Mail className="w-3.5 h-3.5" />
                Otwórz e-mail
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
