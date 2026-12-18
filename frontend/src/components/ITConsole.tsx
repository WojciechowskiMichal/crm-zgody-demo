import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  FolderKanban,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  LockOpen,
  Palette,
  Save,
  Search,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  AppSettings,
  AuditLogEntry,
  DEFAULT_ROLE_LABELS,
  EmailNotificationResult,
  Role,
  RoleLabels,
  UserAccount,
} from '../types/crm';
import { resolveApiUrl } from '../api/client';

export type ITTab = 'projects' | 'users' | 'logs' | 'branding';

interface ITConsoleProps {
  activeTab: ITTab;
  onTabChange: (tab: ITTab) => void;
  users: UserAccount[];
  currentUserId: string;
  auditLogs: AuditLogEntry[];
  allowedDomain?: string;
  settings: AppSettings;
  onSaveSettings: (next: Partial<AppSettings>) => Promise<void>;
  onUploadLogo: (file: File) => Promise<string | void>;
  onApproveUser: (
    userId: string,
    role: Role
  ) => Promise<{ emailNotification?: EmailNotificationResult } | void> | void;
  onRejectUser: (userId: string) => Promise<void> | void;
  onChangeUserRole: (userId: string, role: Role) => Promise<void> | void;
  onResetUserPassword: (
    userId: string,
    payload: { newPassword?: string; mustChangePassword: boolean }
  ) => Promise<{ message: string; temporaryPassword?: string } | void>;
  onClearUserPassword: (userId: string) => Promise<void>;
  onSuspendUser: (userId: string) => Promise<void>;
  onActivateUser: (userId: string) => Promise<void>;
  onResetUser2fa: (userId: string) => Promise<void>;
  onDeleteUser: (userId: string) => Promise<void> | void;
  onExportAuditLogsCsv: () => Promise<void>;
  children?: React.ReactNode;
}

export const ITConsole: React.FC<ITConsoleProps> = ({
  activeTab,
  onTabChange,
  users,
  currentUserId,
  auditLogs,
  allowedDomain = '',
  settings,
  onSaveSettings,
  onUploadLogo,
  onApproveUser,
  onRejectUser,
  onChangeUserRole,
  onResetUserPassword,
  onClearUserPassword,
  onSuspendUser,
  onActivateUser,
  onResetUser2fa,
  onDeleteUser,
  onExportAuditLogsCsv,
  children,
}) => {
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | Role>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | UserAccount['status']
  >('ALL');
  const [exportingCsv, setExportingCsv] = useState(false);

  // Modal resetu hasła
  const [resetPwTarget, setResetPwTarget] = useState<UserAccount | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resetPwGenerate, setResetPwGenerate] = useState(true);
  const [resetPwMustChange, setResetPwMustChange] = useState(true);
  const [resetPwLoading, setResetPwLoading] = useState(false);
  const [resetPwResult, setResetPwResult] = useState<{
    message: string;
    temporaryPassword?: string;
  } | null>(null);
  const [copiedTempPw, setCopiedTempPw] = useState(false);

  // Modal potwierdzenia akcji krytycznej (clear-password / reset-2fa / delete)
  const [confirmAction, setConfirmAction] = useState<{
    type: 'clear-password' | 'reset-2fa' | 'delete-user';
    user: UserAccount;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [approveNotice, setApproveNotice] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  // Konfiguracja aplikacji i stanowisk (IT-only)
  const [brandAppName, setBrandAppName] = useState(settings.appName);
  const [brandAppDesc, setBrandAppDesc] = useState(settings.appDescription);
  const [brandCompanyName, setBrandCompanyName] = useState(settings.companyName);
  const [brandAllowedDomain, setBrandAllowedDomain] = useState(
    settings.allowedDomain
  );
  const [brandLogoUrl, setBrandLogoUrl] = useState(settings.logoUrl);
  const [brandRoleLabels, setBrandRoleLabels] = useState<RoleLabels>({
    ...DEFAULT_ROLE_LABELS,
    ...(settings.roleLabels || {}),
  });
  const [brandSaving, setBrandSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [brandNotice, setBrandNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setBrandAppName(settings.appName);
    setBrandAppDesc(settings.appDescription);
    setBrandCompanyName(settings.companyName);
    setBrandAllowedDomain(settings.allowedDomain);
    setBrandLogoUrl(settings.logoUrl);
    setBrandRoleLabels({
      ...DEFAULT_ROLE_LABELS,
      ...(settings.roleLabels || {}),
    });
  }, [settings]);

  const roleLabels: RoleLabels = {
    ...DEFAULT_ROLE_LABELS,
    ...(settings.roleLabels || {}),
  };

  const handleBrandSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandNotice(null);
    setBrandSaving(true);
    try {
      await onSaveSettings({
        appName: brandAppName.trim() || 'CRM - Zgody',
        appDescription:
          brandAppDesc.trim() ||
          'Zarządzanie działkami i zgodami właścicieli w terenie.',
        companyName: brandCompanyName.trim() || 'Przykładowa Firma Sp. z o.o.',
        allowedDomain: brandAllowedDomain.trim().replace(/^@/, '').toLowerCase(),
        logoUrl: brandLogoUrl,
        roleLabels: {
          PMO: brandRoleLabels.PMO.trim() || DEFAULT_ROLE_LABELS.PMO,
          ASYSTENT:
            brandRoleLabels.ASYSTENT.trim() || DEFAULT_ROLE_LABELS.ASYSTENT,
          TEREN: brandRoleLabels.TEREN.trim() || DEFAULT_ROLE_LABELS.TEREN,
          PROJEKTANT:
            brandRoleLabels.PROJEKTANT.trim() || DEFAULT_ROLE_LABELS.PROJEKTANT,
          IT: brandRoleLabels.IT.trim() || DEFAULT_ROLE_LABELS.IT,
        },
      });
      setBrandNotice({
        type: 'success',
        text: 'Konfiguracja aplikacji i stanowisk została zapisana oraz odnotowana w Audit Logu.',
      });
    } catch (err) {
      setBrandNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Nie udało się zapisać konfiguracji.',
      });
    } finally {
      setBrandSaving(false);
    }
  };

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBrandNotice(null);
    setLogoUploading(true);
    try {
      const url = await onUploadLogo(file);
      if (url) {
        setBrandLogoUrl(url);
      }
      setBrandNotice({
        type: 'success',
        text: 'Logo aplikacji zostało wgrane i zapisane.',
      });
    } catch (err) {
      setBrandNotice({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Nie udało się wgrać pliku logo.',
      });
    } finally {
      setLogoUploading(false);
      e.target.value = '';
    }
  };

  const handleApproveClick = async (userId: string, role: Role) => {
    setApproveNotice(null);
    const res = await onApproveUser(userId, role);
    if (res && 'emailNotification' in res && res.emailNotification) {
      if (res.emailNotification.sent) {
        setApproveNotice({
          type: 'success',
          text: 'Konto zatwierdzone. Wysłano powiadomienie e-mail na adres użytkownika.',
        });
      } else {
        setApproveNotice({
          type: 'warning',
          text: 'Konto zatwierdzone. Powiadomienie e-mail nie zostało wysłane (skonfiguruj SMTP w backend/.env).',
        });
      }
    }
  };

  const pendingCount = users.filter((u) => u.status === 'PENDING').length;
  const activeCount = users.filter((u) => u.status === 'ACTIVE').length;
  const flaggedCount = users.filter(
    (u) =>
      u.status === 'REJECTED' ||
      u.status === 'SUSPENDED' ||
      u.isForeignDomain
  ).length;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (
        q &&
        !u.name.toLowerCase().includes(q) &&
        !u.email.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [users, userSearch, roleFilter, statusFilter]);

  const formatLastLogin = (val?: string | null) => {
    if (!val) return 'Brak logowań';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pl-PL', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const openResetPasswordModal = (user: UserAccount) => {
    setResetPwTarget(user);
    setResetPwValue('');
    setResetPwGenerate(true);
    setResetPwMustChange(true);
    setResetPwResult(null);
    setCopiedTempPw(false);
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwTarget) return;
    if (!resetPwGenerate && resetPwValue.length < 8) return;

    setResetPwLoading(true);
    try {
      const res = await onResetUserPassword(resetPwTarget.id, {
        newPassword: resetPwGenerate ? undefined : resetPwValue,
        mustChangePassword: resetPwMustChange,
      });
      if (res) {
        setResetPwResult(res);
      } else {
        setResetPwTarget(null);
      }
    } finally {
      setResetPwLoading(false);
    }
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction) return;
    setConfirmLoading(true);
    try {
      if (confirmAction.type === 'clear-password') {
        await onClearUserPassword(confirmAction.user.id);
      } else if (confirmAction.type === 'reset-2fa') {
        await onResetUser2fa(confirmAction.user.id);
      } else if (confirmAction.type === 'delete-user') {
        await onDeleteUser(confirmAction.user.id);
      }
      setConfirmAction(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      await onExportAuditLogsCsv();
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Karty statystyk Konsoli IT */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-emerald-50/70 border border-emerald-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">Aktywne konta</p>
          <p className="text-2xl font-extrabold text-emerald-900 mt-1 font-display tabular-nums">
            {activeCount}
          </p>
          <p className="text-[11px] text-emerald-700 mt-0.5">
            Zweryfikowany dostęp RBAC
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-amber-50/70 border border-amber-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Kolejka rejestracji
          </p>
          <p className="text-2xl font-extrabold text-amber-900 mt-1 font-display tabular-nums">
            {pendingCount}
          </p>
          <p className="text-[11px] text-amber-700 mt-0.5">
            Oczekuje na akceptację IT
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-rose-50/70 border border-rose-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Alerty / Zablokowane
          </p>
          <p className="text-2xl font-extrabold text-rose-900 mt-1 font-display tabular-nums">
            {flaggedCount}
          </p>
          <p className="text-[11px] text-rose-700 mt-0.5">
            Obce domeny, zawieszenia, odrzucenia
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-gradient-to-br from-white to-indigo-50/70 border border-indigo-200/80 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Wpisy Audit Log
          </p>
          <p className="text-2xl font-extrabold text-indigo-900 mt-1 font-display tabular-nums">
            {auditLogs.length}
          </p>
          <p className="text-[11px] text-indigo-700 mt-0.5">
            Pełna ścieżka bezpieczeństwa
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-2xl p-1.5 flex flex-wrap gap-1.5 shadow-soft">
        <button
          type="button"
          onClick={() => onTabChange('projects')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'projects'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
          Projekty i Działki
        </button>

        <button
          type="button"
          onClick={() => onTabChange('users')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'users'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          Użytkownicy i Rejestracja
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-500 text-white">
              {pendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('logs')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'logs'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Activity className="w-4 h-4" />
          Logi Systemowe ({auditLogs.length})
        </button>

        <button
          type="button"
          onClick={() => onTabChange('branding')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'branding'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Palette className="w-4 h-4" />
          Konfiguracja aplikacji i Stanowisk
        </button>
      </div>

      {activeTab === 'projects' && <div>{children}</div>}

      {activeTab === 'users' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden">
          {approveNotice && (
            <div
              className={`px-6 py-3 border-b text-xs font-semibold flex items-center justify-between gap-2 ${
                approveNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {approveNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>{approveNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setApproveNotice(null)}
                className="p-1 rounded-lg hover:bg-black/5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="px-6 py-4 border-b border-slate-200/80 bg-slate-50/50 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Użytkownicy i kolejka rejestracji
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {allowedDomain ? (
                  <>
                    Zarządzaj kontami, rolami, hasłami oraz 2FA. Wnioski spoza
                    domeny{' '}
                    <code className="font-mono text-slate-700">
                      @{allowedDomain}
                    </code>{' '}
                    są oznaczane ostrzeżeniem.
                  </>
                ) : (
                  'Zarządzaj kontami, rolami, hasłami oraz 2FA. Brak ograniczenia domeny e-mail przy rejestracji.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Szukaj użytkownika..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'ALL' | Role)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Wszystkie role</option>
                <option value="PMO">{roleLabels.PMO} (PMO)</option>
                <option value="ASYSTENT">{roleLabels.ASYSTENT} (ASYSTENT)</option>
                <option value="TEREN">{roleLabels.TEREN} (TEREN)</option>
                <option value="PROJEKTANT">{roleLabels.PROJEKTANT} (PROJEKTANT)</option>
                <option value="IT">{roleLabels.IT} (IT)</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'ALL' | UserAccount['status']
                  )
                }
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Wszystkie statusy</option>
                <option value="ACTIVE">Aktywny</option>
                <option value="PENDING">Oczekuje</option>
                <option value="SUSPENDED">Zablokowany</option>
                <option value="REJECTED">Odrzucony</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto crm-scroll">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Użytkownik</th>
                  <th className="px-5 py-3">E-mail</th>
                  <th className="px-5 py-3">Rola</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">2FA</th>
                  <th className="px-5 py-3">Ostatnie logowanie</th>
                  <th className="px-5 py-3 text-right">Akcje IT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const canManageCredentials =
                    !u.isProtected || u.id === currentUserId;
                  return (
                    <tr
                      key={u.id}
                      className={
                        u.isForeignDomain && u.status === 'PENDING'
                          ? 'bg-rose-50/70'
                          : u.status === 'SUSPENDED'
                          ? 'bg-slate-50/80'
                          : ''
                      }
                    >
                      <td className="px-5 py-3 font-semibold text-slate-900">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{u.name}</span>
                          {u.isProtected && (
                            <span
                              title="Konto chronione (Root)"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-100 text-purple-800"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              Root
                            </span>
                          )}
                          {u.mustChangePassword && (
                            <span
                              title="Wymagana zmiana hasła przy logowaniu"
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800"
                            >
                              Zmiana hasła
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-slate-700">{u.email}</span>
                          {u.isForeignDomain && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700">
                              <AlertTriangle className="w-3 h-3" />
                              Obca domena
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        {u.isProtected ? (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold">
                            {roleLabels[u.role] || u.role}
                          </span>
                        ) : (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              onChangeUserRole(u.id, e.target.value as Role)
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold"
                          >
                            <option value="TEREN">{roleLabels.TEREN}</option>
                            <option value="ASYSTENT">
                              {roleLabels.ASYSTENT}
                            </option>
                            <option value="PMO">{roleLabels.PMO}</option>
                            <option value="PROJEKTANT">
                              {roleLabels.PROJEKTANT}
                            </option>
                            <option value="IT">{roleLabels.IT}</option>
                          </select>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                            u.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : u.status === 'PENDING'
                              ? 'bg-amber-100 text-amber-800'
                              : u.status === 'SUSPENDED'
                              ? 'bg-slate-200 text-slate-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {u.status === 'ACTIVE'
                            ? 'Aktywny'
                            : u.status === 'PENDING'
                            ? 'Oczekuje'
                            : u.status === 'SUSPENDED'
                            ? 'Zablokowany'
                            : 'Odrzucony'}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                            u.twoFactorEnabled
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          <Smartphone className="w-3 h-3" />
                          {u.twoFactorEnabled ? 'Aktywne' : 'Brak'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        {formatLastLogin(u.lastLoginAt)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                          {u.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveClick(u.id, u.role)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Zatwierdź
                              </button>
                              {!u.isProtected && (
                                <button
                                  type="button"
                                  onClick={() => onRejectUser(u.id)}
                                  className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  Odrzuć
                                </button>
                              )}
                            </>
                          )}

                          {canManageCredentials && (
                            <>
                              <button
                                type="button"
                                onClick={() => openResetPasswordModal(u)}
                                className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50"
                                title="Zmień / Zresetuj hasło"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    type: 'clear-password',
                                    user: u,
                                  })
                                }
                                className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50"
                                title="Usuń hasło (unieważnij i wyloguj sesje)"
                              >
                                <ShieldOff className="w-4 h-4" />
                              </button>
                            </>
                          )}

                          {u.twoFactorEnabled && canManageCredentials && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  type: 'reset-2fa',
                                  user: u,
                                })
                              }
                              className="px-2 py-1 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-800 text-[11px] font-semibold"
                              title="Awaryjnie wyłącz 2FA"
                            >
                              Resetuj 2FA
                            </button>
                          )}

                          {!u.isProtected && u.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => onSuspendUser(u.id)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                              title="Zablokuj konto"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          )}

                          {!u.isProtected && u.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              onClick={() => onActivateUser(u.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1"
                              title="Odblokuj konto"
                            >
                              <LockOpen className="w-3.5 h-3.5" />
                              Odblokuj
                            </button>
                          )}

                          {!u.isProtected && u.id !== currentUserId ? (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  type: 'delete-user',
                                  user: u,
                                })
                              }
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="Usuń konto"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            u.isProtected && (
                              <span className="text-[11px] text-slate-400 italic pl-1">
                                Chronione
                              </span>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-5 py-8 text-center text-xs text-slate-500"
                    >
                      Brak użytkowników spełniających wybrane kryteria
                      filtrowania.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'branding' && (
        <form
          onSubmit={handleBrandSave}
          className="bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200/80 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Palette className="w-4 h-4 text-indigo-600" />
                Konfiguracja aplikacji i Stanowisk (Admin IT)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Zmiany są widoczne publicznie na ekranie logowania, w pasku
                bocznym oraz w nazwach ról w całym systemie.
              </p>
            </div>
            <button
              type="submit"
              disabled={brandSaving}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition"
            >
              {brandSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Zapisz konfigurację
            </button>
          </div>

          <div className="p-6 space-y-6">
            {brandNotice && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  brandNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {brandNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{brandNotice.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Lewa kolumna: Branding i domena */}
              <div className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Identyfikacja aplikacji i firmy
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nazwa aplikacji
                  </label>
                  <input
                    type="text"
                    required
                    value={brandAppName}
                    onChange={(e) => setBrandAppName(e.target.value)}
                    placeholder="np. CRM-Zgody"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Opis aplikacji (ekran logowania i sidebar)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={brandAppDesc}
                    onChange={(e) => setBrandAppDesc(e.target.value)}
                    placeholder="Krótki opis platformy..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nazwa firmy
                    </label>
                    <input
                      type="text"
                      required
                      value={brandCompanyName}
                      onChange={(e) => setBrandCompanyName(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Domena firmowa
                    </label>
                    <input
                      type="text"
                      required
                      value={brandAllowedDomain}
                      onChange={(e) => setBrandAllowedDomain(e.target.value)}
                      placeholder="np. firma.pl (puste = bez ograniczeń)"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-900"
                    />
                  </div>
                </div>

                {/* Logo */}
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-indigo-600" />
                      Logo aplikacji (PNG, JPG, WEBP)
                    </span>
                    {brandLogoUrl && (
                      <button
                        type="button"
                        onClick={() => setBrandLogoUrl('')}
                        className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                      >
                        Usuń logo
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-4">
                    {brandLogoUrl ? (
                      <img
                        src={resolveApiUrl(brandLogoUrl)}
                        alt="Podgląd logo"
                        className="w-14 h-14 rounded-xl object-contain bg-white border border-slate-200 p-1.5 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0">
                        <Building2 className="w-7 h-7" />
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition">
                      {logoUploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-indigo-600" />
                      )}
                      {logoUploading ? 'Wgrywanie...' : 'Wgraj nowe logo'}
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp"
                        onChange={handleLogoFileChange}
                        disabled={logoUploading}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Prawa kolumna: Nazwy stanowisk */}
              <div className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Nazwy stanowisk (Role w systemie)
                </h3>
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  {(
                    [
                      { key: 'PMO', hint: 'Kierownik / koordynator biura' },
                      { key: 'ASYSTENT', hint: 'Wsparcie operacyjne i działki' },
                      { key: 'TEREN', hint: 'Praca w terenie i wyjazdy' },
                      { key: 'PROJEKTANT', hint: 'Zadania projektowe' },
                      { key: 'IT', hint: 'Administrator systemu' },
                    ] as { key: Role; hint: string }[]
                  ).map((item) => (
                    <div key={item.key}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-800">
                          Rola {item.key}
                        </label>
                        <span className="text-[11px] text-slate-500">
                          {item.hint}
                        </span>
                      </div>
                      <input
                        type="text"
                        required
                        value={brandRoleLabels[item.key]}
                        onChange={(e) =>
                          setBrandRoleLabels((prev) => ({
                            ...prev,
                            [item.key]: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-900"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </form>
      )}

      {activeTab === 'logs' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-soft overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200/80 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Audit Log — Rejestr zdarzeń systemowych
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Wszystkie operacje zapisywane w bazie danych (logowania, 2FA,
                zmiany statusów, akcje masowe, eksporty CSV, zarządzanie
                projektami).
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exportingCsv}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-indigo-600 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              {exportingCsv ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Eksportuj Audit Log (CSV)
            </button>
          </div>
          <div className="overflow-x-auto max-h-[540px] crm-scroll">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 uppercase text-slate-500 font-semibold border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="px-5 py-3">Czas</th>
                  <th className="px-5 py-3">Aktor</th>
                  <th className="px-5 py-3">Rola</th>
                  <th className="px-5 py-3">Akcja</th>
                  <th className="px-5 py-3">Szczegóły</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt)
                        .toISOString()
                        .slice(0, 19)
                        .replace('T', ' ')}
                    </td>
                    <td className="px-5 py-2.5 font-semibold text-slate-900">
                      {log.actorName}
                    </td>
                    <td className="px-5 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                        {log.actorRole}
                      </span>
                    </td>
                    <td className="px-5 py-2.5 font-mono font-semibold text-indigo-700">
                      {log.action}
                    </td>
                    <td className="px-5 py-2.5 text-slate-700">
                      {log.details}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal resetu / zmiany hasła przez IT */}
      {resetPwTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-indigo-600" />
                  Reset hasła użytkownika
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {resetPwTarget.name} ({resetPwTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetPwTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetPwResult ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{resetPwResult.message}</span>
                </div>
                {resetPwResult.temporaryPassword && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">
                      Wygenerowane hasło tymczasowe (przekaż użytkownikowi):
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 px-3 py-2 rounded-lg bg-white border border-slate-200 font-mono text-sm font-bold text-slate-900 select-all">
                        {resetPwResult.temporaryPassword}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(
                            resetPwResult.temporaryPassword || ''
                          );
                          setCopiedTempPw(true);
                          setTimeout(() => setCopiedTempPw(false), 1800);
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedTempPw ? 'Skopiowano' : 'Kopiuj'}
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setResetPwTarget(null)}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                  >
                    Zamknij
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResetPwGenerate(true)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                      resetPwGenerate
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Wygeneruj tymczasowe
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetPwGenerate(false)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                      !resetPwGenerate
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Wpisz ręcznie
                  </button>
                </div>

                {!resetPwGenerate && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nowe hasło (min. 8 znaków)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetPwValue}
                      onChange={(e) => setResetPwValue(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={resetPwMustChange}
                    onChange={(e) => setResetPwMustChange(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>
                    Wymuś zmianę hasła po zalogowaniu (
                    <code>mustChangePassword</code>)
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetPwTarget(null)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={resetPwLoading}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    {resetPwLoading && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    Zresetuj hasło
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal potwierdzenia krytycznych akcji IT */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {confirmAction.type === 'clear-password'
                    ? 'Unieważnić hasło użytkownika?'
                    : confirmAction.type === 'reset-2fa'
                    ? 'Wyłączyć awaryjnie 2FA?'
                    : 'Usunąć konto użytkownika?'}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {confirmAction.type === 'clear-password'
                    ? `Obecne hasło dla ${confirmAction.user.email} zostanie unieważnione, a wszystkie sesje wylogowane. Użytkownik nie zaloguje się do czasu nadania nowego hasła.`
                    : confirmAction.type === 'reset-2fa'
                    ? `Weryfikacja dwuetapowa (2FA) zostanie wyłączona dla ${confirmAction.user.email}. Użytkownik będzie mógł ponownie skonfigurować ją w Ustawieniach.`
                    : `Konto ${confirmAction.user.name} (${confirmAction.user.email}) zostanie trwale usunięte z bazy danych.`}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={confirmLoading}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleConfirmExecute}
                disabled={confirmLoading}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {confirmLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Potwierdź
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
