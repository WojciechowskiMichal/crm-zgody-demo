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
  DEFAULT_ROLE_LABELS,
  HistoryType,
  MailStatus,
  Plot,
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
  getGoogleMapsUrl,
  getPlotConsentStats,
  getPlotSlaAlerts,
  getPlotTripsCount,
  MAIL_STATUS_LABELS,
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
  companyName?: string;
  roleLabels?: RoleLabels;
  slaThresholds?: SlaThresholds;
  onClose: () => void;
  onChangePlotStatus: (plotId: string, status: PlotStatus) => Promise<void>;
  onAdjustTrips: (plotId: string, delta: number) => Promise<void>;
  onAddOwner: (
    plotId: string,
    owner: { name: string; phone: string; share: string }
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
  onAddDesignerTask: (plotId: string, question: string) => Promise<void>;
  onResolveDesignerTask: (
    plotId: string,
    taskId: string,
    resolution: string
  ) => Promise<void>;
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
  companyName = 'Przykładowa Firma Sp. z o.o.',
  roleLabels,
  slaThresholds,
  onClose,
  onChangePlotStatus,
  onAdjustTrips,
  onAddOwner,
  onUpdateOwnerStatus,
  onDeleteOwner,
  onAddNote,
  onDeleteNote,
  onAddShipment,
  onUpdateShipment,
  onDeleteShipment,
  onAddDesignerTask,
  onResolveDesignerTask,
  onUploadAttachment,
  onDownloadAttachment,
  onDeleteAttachment,
  onOpenStatement,
}) => {
  const [tab, setTab] = useState<DetailTab>('owners');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newOwnerShare, setNewOwnerShare] = useState('1/1');

  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState<HistoryType>(
    currentUser.role === 'TEREN'
      ? 'WIZYTA'
      : currentUser.role === 'PROJEKTANT'
      ? 'PROJEKTANT'
      : currentUser.role === 'ASYSTENT'
      ? 'ASYSTENT'
      : 'PMO'
  );

  const [newQuestion, setNewQuestion] = useState('');
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);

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

  const labels: RoleLabels = {
    ...DEFAULT_ROLE_LABELS,
    ...(roleLabels || {}),
  };
  const stats = getPlotConsentStats(plot);
  const alerts = getPlotSlaAlerts(plot, slaThresholds);
  const tripsCount = getPlotTripsCount(plot);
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
      share: newOwnerShare.trim() || '1/1',
    });
    setNewOwnerName('');
    setNewOwnerPhone('');
    setNewOwnerShare('1/1');
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    const effectiveType = currentUser.role === 'TEREN' ? 'WIZYTA' : noteType;
    await onAddNote(plot.id, effectiveType, noteText.trim());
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
          <a
            href={getGoogleMapsUrl(plot, project)}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <MapPin className="w-3.5 h-3.5 text-emerald-300" />
            Mapa
          </a>
          <button
            type="button"
            onClick={() => onOpenStatement(plot)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold flex items-center gap-1.5 shadow-sm transition"
          >
            <Printer className="w-3.5 h-3.5" />
            Drukuj Oświadczenie A4
          </button>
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
                  return (
                    <div
                      key={owner.id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {owner.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Udział: <strong>{owner.share}</strong> • Tel:{' '}
                          {owner.phone || 'Brak telefonu'}
                        </p>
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
                          <option value="W trakcie">W trakcie</option>
                          <option value="Zgoda">Zgoda</option>
                          <option value="Odmowa">Odmowa</option>
                        </select>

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
              <div className="flex flex-wrap gap-2">
                {currentUser.role !== 'TEREN' && (
                  <select
                    value={noteType}
                    onChange={(e) => setNoteType(e.target.value as HistoryType)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="PMO">{labels.PMO}</option>
                    <option value="ASYSTENT">{labels.ASYSTENT}</option>
                    <option value="WIZYTA">Wizyta w terenie ({labels.TEREN})</option>
                    <option value="PROJEKTANT">{labels.PROJEKTANT}</option>
                  </select>
                )}
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={
                    currentUser.role === 'TEREN'
                      ? 'Dodaj notatkę „Wizyta w terenie”...'
                      : 'Dodaj wpis do historii działki...'
                  }
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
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
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-semibold text-slate-700">
                        {entry.type === 'WIZYTA'
                          ? 'Wizyta w terenie'
                          : labels[entry.type as Role] || entry.type}
                      </span>
                      <span className="font-semibold text-slate-700">
                        {entry.authorName} ({labels[entry.authorRole] || entry.authorRole})
                      </span>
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
                  await onAddDesignerTask(plot.id, newQuestion.trim());
                  setNewQuestion('');
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="Nowe zlecenie / pytanie do Projektanta..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold"
                >
                  Zleć Projektantowi
                </button>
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Zgłosił: {t.createdByName} •{' '}
                        {formatShortDate(t.createdAt)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          t.status === 'OPEN'
                            ? 'bg-purple-200 text-purple-900'
                            : 'bg-emerald-200 text-emerald-900'
                        }`}
                      >
                        {t.status === 'OPEN' ? 'Otwarte' : 'Rozwiązane'}
                      </span>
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
