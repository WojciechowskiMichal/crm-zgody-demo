import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building,
  CheckCircle2,
  Clock,
  CloudSun,
  Copy,
  KeyRound,
  LayoutGrid,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { AppSettings, DEFAULT_SETTINGS, UserAccount } from '../types/crm';
import {
  loadMessageTemplates,
  MessageChannel,
  MessageTemplate,
  resetMessageTemplates,
  saveMessageTemplates,
} from '../utils/templates';

interface SettingsViewProps {
  settings: AppSettings;
  currentUser: UserAccount;
  canEditSystemSettings: boolean;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onPasswordChanged?: () => void;
  onTwoFactorChanged?: (enabled: boolean) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  currentUser,
  canEditSystemSettings,
  onSaveSettings,
  onPasswordChanged,
  onTwoFactorChanged,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Zmiana hasła
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Konfigurator 2FA (Microsoft / Google Authenticator)
  const [twoFactorSetup, setTwoFactorSetup] = useState<{
    secret: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [disable2faOpen, setDisable2faOpen] = useState(false);
  const [disable2faPassword, setDisable2faPassword] = useState('');
  const [disable2faCode, setDisable2faCode] = useState('');
  const [twoFactorLoading, setTwoFactorLoading] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [twoFactorSuccess, setTwoFactorSuccess] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Szablony SMS i e-mail (localStorage)
  const [templates, setTemplates] = useState<MessageTemplate[]>(() =>
    loadMessageTemplates()
  );
  const [selectedTplId, setSelectedTplId] = useState<string>(
    () => loadMessageTemplates()[0]?.id || ''
  );
  const [tplSavedNotice, setTplSavedNotice] = useState(false);

  const selectedTemplate =
    templates.find((t) => t.id === selectedTplId) || templates[0] || null;

  const updateSelectedTemplate = (patch: Partial<MessageTemplate>) => {
    if (!selectedTemplate) return;
    const next = templates.map((t) =>
      t.id === selectedTemplate.id ? { ...t, ...patch } : t
    );
    setTemplates(next);
    saveMessageTemplates(next);
    setTplSavedNotice(true);
    setTimeout(() => setTplSavedNotice(false), 1800);
  };

  const handleAddTemplate = (channel: MessageChannel) => {
    const newTpl: MessageTemplate = {
      id: `custom-${Date.now()}`,
      channel,
      title:
        channel === 'SMS'
          ? 'Nowy szablon SMS'
          : 'Nowy szablon e-mail',
      subject:
        channel === 'EMAIL'
          ? 'Sprawa działki nr {{dzialka}} ({{obreb}})'
          : undefined,
      body: 'Dzień dobry {{wlasciciel}}, kontakt w sprawie działki nr {{dzialka}} ({{obreb}}) dla inwestycji {{inwestor}}. {{firma}}, tel. {{telefon}}.',
    };
    const next = [...templates, newTpl];
    setTemplates(next);
    saveMessageTemplates(next);
    setSelectedTplId(newTpl.id);
  };

  const handleDeleteTemplate = (id: string) => {
    if (templates.length <= 1) return;
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    saveMessageTemplates(next);
    if (selectedTplId === id) {
      setSelectedTplId(next[0]?.id || '');
    }
  };

  const handleResetTemplates = () => {
    const defaults = resetMessageTemplates();
    setTemplates(defaults);
    setSelectedTplId(defaults[0]?.id || '');
    setTplSavedNotice(true);
    setTimeout(() => setTplSavedNotice(false), 2000);
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const isIT = currentUser.role === 'IT';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSystemSettings) return;
    setSaveError(null);
    setSaving(true);
    try {
      const sanitized: AppSettings = {
        ...draft,
        slaMailDays: Math.max(1, Number(draft.slaMailDays) || 14),
        slaDesignerDays: Math.max(1, Number(draft.slaDesignerDays) || 7),
        slaFieldDays: Math.max(1, Number(draft.slaFieldDays) || 7),
        companyName: isIT
          ? draft.companyName.trim() || 'Przykładowa Firma Sp. z o.o.'
          : settings.companyName,
        defaultInvestor: draft.defaultInvestor.trim() || 'OPL',
        allowedDomain: isIT
          ? draft.allowedDomain.trim().replace(/^@/, '').toLowerCase()
          : settings.allowedDomain,
        defaultWeatherCity: draft.defaultWeatherCity.trim() || 'Lwówek Śląski',
        appName: isIT ? draft.appName : settings.appName,
        appDescription: isIT ? draft.appDescription : settings.appDescription,
        logoUrl: isIT ? draft.logoUrl : settings.logoUrl,
        roleLabels: isIT ? draft.roleLabels : settings.roleLabels,
      };
      await onSaveSettings(sanitized);
      setDraft(sanitized);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Nie udało się zapisać ustawień.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!canEditSystemSettings) return;
    const nextDefaults: AppSettings = isIT
      ? DEFAULT_SETTINGS
      : {
          ...DEFAULT_SETTINGS,
          appName: settings.appName,
          appDescription: settings.appDescription,
          companyName: settings.companyName,
          logoUrl: settings.logoUrl,
          allowedDomain: settings.allowedDomain,
          roleLabels: settings.roleLabels,
        };
    setDraft(nextDefaults);
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveSettings(nextDefaults);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : 'Nie udało się przywrócić ustawień.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword || !newPassword) {
      setPwError('Wpisz obecne oraz nowe hasło.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('Nowe hasło musi mieć co najmniej 8 znaków.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Nowe hasło i potwierdzenie nie są identyczne.');
      return;
    }

    setPwLoading(true);
    try {
      const res = await api.auth.changePassword(currentPassword, newPassword);
      setPwSuccess(res.message || 'Hasło zostało zmienione.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (onPasswordChanged) {
        setTimeout(() => onPasswordChanged(), 1800);
      }
    } catch (err) {
      setPwError(
        err instanceof ApiError
          ? err.message
          : 'Nie udało się zmienić hasła.'
      );
    } finally {
      setPwLoading(false);
    }
  };

  const handleStart2faSetup = async () => {
    setTwoFactorError(null);
    setTwoFactorSuccess(null);
    setTwoFactorLoading(true);
    try {
      const res = await api.auth.setup2fa();
      setTwoFactorSetup({
        secret: res.secret,
        qrCodeDataUrl: res.qrCodeDataUrl,
      });
      setTwoFactorCode('');
    } catch (err) {
      setTwoFactorError(
        err instanceof ApiError
          ? err.message
          : 'Nie udało się zainicjować konfiguracji 2FA.'
      );
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorError(null);
    const cleaned = twoFactorCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setTwoFactorError('Wpisz 6-cyfrowy kod z aplikacji Authenticator.');
      return;
    }
    setTwoFactorLoading(true);
    try {
      const res = await api.auth.enable2fa(cleaned);
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      setTwoFactorSuccess(
        res.message || 'Weryfikacja dwuetapowa (2FA) została włączona.'
      );
      onTwoFactorChanged?.(true);
    } catch (err) {
      setTwoFactorError(
        err instanceof ApiError ? err.message : 'Nie udało się aktywować 2FA.'
      );
    } finally {
      setTwoFactorLoading(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorError(null);
    if (!disable2faPassword) {
      setTwoFactorError('Podaj obecne hasło, aby wyłączyć 2FA.');
      return;
    }
    const cleanedCode = disable2faCode.replace(/\s+/g, '');
    if (cleanedCode && !/^\d{6}$/.test(cleanedCode)) {
      setTwoFactorError('Kod 2FA (jeśli podany) musi mieć 6 cyfr.');
      return;
    }
    setTwoFactorLoading(true);
    try {
      const res = await api.auth.disable2fa(
        disable2faPassword,
        cleanedCode || undefined
      );
      setDisable2faOpen(false);
      setDisable2faPassword('');
      setDisable2faCode('');
      setTwoFactorSuccess(
        res.message || 'Weryfikacja dwuetapowa (2FA) została wyłączona.'
      );
      onTwoFactorChanged?.(false);
    } catch (err) {
      setTwoFactorError(
        err instanceof ApiError ? err.message : 'Nie udało się wyłączyć 2FA.'
      );
    } finally {
      setTwoFactorLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight font-display flex items-center gap-2.5">
              <Settings className="w-6 h-6 text-indigo-600" />
              Ustawienia systemu CRM-Zgody
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Konfiguracja progów SLA, wyglądu tabeli, firmy, pogody oraz
              bezpieczeństwa konta.
            </p>
          </div>

          {canEditSystemSettings && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                disabled={saving}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Przywróć domyślne
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Zapisz ustawienia
              </button>
            </div>
          )}
        </div>

        {savedNotice && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            Ustawienia zostały zapisane w bazie danych i natychmiast zastosowane.
          </div>
        )}

        {saveError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            {saveError}
          </div>
        )}

        {canEditSystemSettings && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* a) Alerty SLA */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" />
                Alerty SLA (progi w dniach)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Poczta (dni)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={draft.slaMailDays}
                    onChange={(e) =>
                      setDraft({ ...draft, slaMailDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Projektant (dni)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={draft.slaDesignerDays}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        slaDesignerDays: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Brak postępu (dni)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={draft.slaFieldDays}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        slaFieldDays: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* b) Wygląd i tabela */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-indigo-600" />
                Wygląd i kolumny tabeli działek
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Gęstość wierszy tabeli
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'comfortable' as const, label: 'Standardowa' },
                      { id: 'compact' as const, label: 'Kompaktowa' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, tableDensity: opt.id })
                        }
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                          draft.tableDensity === opt.id
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-1 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Widoczność kolumn opcjonalnych
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.showColumnTeryt}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            showColumnTeryt: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Kod TERYT
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.showColumnImportance}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            showColumnImportance: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Ważność (P1/P3)
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.showColumnTrips}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            showColumnTrips: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Kolumna Wyjazdy
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* c) Firma i wydruki */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Building className="w-4 h-4 text-emerald-600" />
                Firma, rejestracja i wydruki A4
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nazwa firmy (nagłówek i szablony oświadczeń)
                  </label>
                  <input
                    type="text"
                    disabled={!isIT}
                    value={draft.companyName}
                    onChange={(e) =>
                      setDraft({ ...draft, companyName: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                  {!isIT && (
                    <p className="text-[11px] text-amber-700 mt-1">
                      Zmiana zastrzeżona wyłącznie dla Admina IT (Konsola IT →
                      Konfiguracja aplikacji i Stanowisk).
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Domyślny inwestor dla nowych projektów
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {[
                      { label: 'Zicom', value: 'Zicom' },
                      { label: 'FCA', value: 'FCA' },
                      { label: 'OPL', value: 'OPL (Orange Polska)' },
                    ].map((preset) => {
                      const active =
                        draft.defaultInvestor.trim().toLowerCase() ===
                        preset.value.toLowerCase();
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            setDraft({ ...draft, defaultInvestor: preset.value })
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, defaultInvestor: '' })
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                        !['zicom', 'fca', 'opl (orange polska)'].includes(
                          draft.defaultInvestor.trim().toLowerCase()
                        )
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Własny
                    </button>
                  </div>
                  <input
                    type="text"
                    value={draft.defaultInvestor}
                    onChange={(e) =>
                      setDraft({ ...draft, defaultInvestor: e.target.value })
                    }
                    placeholder="np. Zicom, FCA lub OPL (Orange Polska)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dozwolona domena firmowa do rejestracji
                  </label>
                  <input
                    type="text"
                    disabled={!isIT}
                    value={draft.allowedDomain}
                    onChange={(e) =>
                      setDraft({ ...draft, allowedDomain: e.target.value })
                    }
                    placeholder="np. firma.pl (puste = bez ograniczeń)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                  />
                  {!isIT && (
                    <p className="text-[11px] text-amber-700 mt-1">
                      Zmiana zastrzeżona wyłącznie dla Admina IT.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* d) Wyjazdy, pogoda i eksport */}
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CloudSun className="w-4 h-4 text-sky-500" />
                Wyjazdy, pogoda i eksport CSV
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Domyślna miejscowość startowa dla pogody
                  </label>
                  <input
                    type="text"
                    value={draft.defaultWeatherCity}
                    onChange={(e) =>
                      setDraft({ ...draft, defaultWeatherCity: e.target.value })
                    }
                    placeholder="np. Lwówek Śląski"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Separator kolumn w eksporcie CSV
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: ';' as const, label: 'Średnik ( ; ) — Excel PL' },
                      { id: ',' as const, label: 'Przecinek ( , ) — Standard' },
                    ].map((sep) => (
                      <button
                        key={sep.id}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, csvSeparator: sep.id })
                        }
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                          draft.csvSeparator === sep.id
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {sep.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </form>

      {/* Bezpieczeństwo konta: Zmiana hasła + 2FA */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleChangePassword}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            Zmiana hasła konta
          </h3>

          {currentUser.mustChangePassword && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                Administrator zresetował Twoje hasło. Ustaw teraz własne,
                bezpieczne hasło (minimum 8 znaków).
              </span>
            </div>
          )}

          {pwError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {pwError}
            </div>
          )}
          {pwSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {pwSuccess}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Obecne hasło
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                placeholder="••••••••"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nowe hasło (min. 8 znaków)
              </label>
              <input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                placeholder="••••••••"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Powtórz nowe hasło
              </label>
              <input
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                placeholder="••••••••"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwLoading}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-indigo-600 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              {pwLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Zmień hasło
            </button>
          </div>
        </form>

        {/* Konfigurator 2FA */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-indigo-600" />
              Weryfikacja dwuetapowa (2FA)
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
                currentUser.twoFactorEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {currentUser.twoFactorEnabled ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Aktywne
                </>
              ) : (
                'Wyłączone'
              )}
            </span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Zabezpiecz konto kodami TOTP z aplikacji{' '}
            <strong>Microsoft Authenticator</strong> lub{' '}
            <strong>Google Authenticator</strong>.
          </p>

          {twoFactorError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {twoFactorError}
            </div>
          )}
          {twoFactorSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {twoFactorSuccess}
            </div>
          )}

          {!currentUser.twoFactorEnabled && !twoFactorSetup && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleStart2faSetup}
                disabled={twoFactorLoading}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                {twoFactorLoading && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Włącz 2FA
              </button>
            </div>
          )}

          {!currentUser.twoFactorEnabled && twoFactorSetup && (
            <form onSubmit={handleEnable2fa} className="space-y-3 pt-1">
              <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <img
                  src={twoFactorSetup.qrCodeDataUrl}
                  alt="Kod QR 2FA"
                  className="w-32 h-32 rounded-lg border border-slate-200 bg-white p-1 shrink-0"
                />
                <div className="space-y-2 text-xs min-w-0 w-full">
                  <p className="font-semibold text-slate-800">
                    1. Zeskanuj kod QR w aplikacji Authenticator
                  </p>
                  <p className="text-slate-600">
                    Lub wpisz klucz ręcznie:
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="px-2 py-1 rounded bg-white border border-slate-200 font-mono text-[11px] text-slate-800 break-all">
                      {twoFactorSetup.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(twoFactorSetup.secret);
                        setCopiedSecret(true);
                        setTimeout(() => setCopiedSecret(false), 1800);
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 shrink-0"
                      title="Kopiuj klucz"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {copiedSecret && (
                    <span className="text-[11px] text-emerald-700 font-medium block">
                      Skopiowano klucz do schowka.
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    2. Wpisz 6-cyfrowy kod z aplikacji
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={twoFactorCode}
                    onChange={(e) =>
                      setTwoFactorCode(
                        e.target.value.replace(/\D/g, '').slice(0, 6)
                      )
                    }
                    placeholder="000000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tracking-widest"
                  />
                </div>
                <button
                  type="submit"
                  disabled={twoFactorLoading || twoFactorCode.length !== 6}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {twoFactorLoading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Potwierdź i aktywuj
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorSetup(null);
                    setTwoFactorCode('');
                    setTwoFactorError(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Anuluj
                </button>
              </div>
            </form>
          )}

          {currentUser.twoFactorEnabled && !disable2faOpen && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setDisable2faOpen(true);
                  setTwoFactorError(null);
                  setTwoFactorSuccess(null);
                }}
                className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition"
              >
                Wyłącz 2FA
              </button>
            </div>
          )}

          {currentUser.twoFactorEnabled && disable2faOpen && (
            <form onSubmit={handleDisable2fa} className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Obecne hasło *
                  </label>
                  <input
                    type="password"
                    required
                    value={disable2faPassword}
                    onChange={(e) => setDisable2faPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kod 2FA (opcjonalnie)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={disable2faCode}
                    onChange={(e) =>
                      setDisable2faCode(
                        e.target.value.replace(/\D/g, '').slice(0, 6)
                      )
                    }
                    placeholder="000000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tracking-widest"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDisable2faOpen(false);
                    setDisable2faPassword('');
                    setDisable2faCode('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={twoFactorLoading}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {twoFactorLoading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Potwierdź wyłączenie 2FA
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Szablony SMS / E-mail */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-soft space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-indigo-600" />
              Szablony SMS i E-mail (zapisywane lokalnie)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Edytuj gotowe wiadomości dla właścicieli działek lub dodaj własne. Zmiany są dostępne od razu na karcie każdej działki.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleAddTemplate('SMS')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Nowy SMS
            </button>
            <button
              type="button"
              onClick={() => handleAddTemplate('EMAIL')}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Nowy E-mail
            </button>
            <button
              type="button"
              onClick={handleResetTemplates}
              className="px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Przywróć domyślne
            </button>
          </div>
        </div>

        {tplSavedNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            Szablony zostały zapisane.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-2 max-h-[340px] overflow-y-auto crm-scroll pr-1">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                onClick={() => setSelectedTplId(tpl.id)}
                className={`p-3 rounded-xl border cursor-pointer transition flex items-start justify-between gap-2 ${
                  selectedTemplate?.id === tpl.id
                    ? 'border-indigo-500 bg-indigo-50/70 shadow-xs'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        tpl.channel === 'SMS'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {tpl.channel}
                    </span>
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {tpl.title}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2">
                    {tpl.body}
                  </p>
                </div>
                {templates.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTemplate(tpl.id);
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                    title="Usuń szablon"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {selectedTemplate && (
            <div className="lg:col-span-7 p-4 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nazwa szablonu
                  </label>
                  <input
                    type="text"
                    value={selectedTemplate.title}
                    onChange={(e) =>
                      updateSelectedTemplate({ title: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kanał
                  </label>
                  <select
                    value={selectedTemplate.channel}
                    onChange={(e) =>
                      updateSelectedTemplate({
                        channel: e.target.value as MessageChannel,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold"
                  >
                    <option value="SMS">SMS</option>
                    <option value="EMAIL">E-mail</option>
                  </select>
                </div>
              </div>

              {selectedTemplate.channel === 'EMAIL' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    Temat wiadomości e-mail
                  </label>
                  <input
                    type="text"
                    value={selectedTemplate.subject || ''}
                    onChange={(e) =>
                      updateSelectedTemplate({ subject: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                    placeholder="Temat wiadomości..."
                  />
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    Treść szablonu
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {[
                      '{{wlasciciel}}',
                      '{{dzialka}}',
                      '{{obreb}}',
                      '{{inwestor}}',
                      '{{firma}}',
                      '{{telefon}}',
                    ].map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() =>
                          updateSelectedTemplate({
                            body: `${selectedTemplate.body}${
                              selectedTemplate.body.endsWith(' ') ? '' : ' '
                            }${token}`,
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-white border border-slate-200 hover:border-indigo-400 text-[10px] font-mono text-indigo-700 transition"
                        title={`Wstaw zmienną ${token}`}
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={selectedTemplate.body}
                  onChange={(e) =>
                    updateSelectedTemplate({ body: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs leading-relaxed"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
