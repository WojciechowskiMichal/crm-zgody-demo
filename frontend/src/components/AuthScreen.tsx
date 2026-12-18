import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { api, ApiError, resolveApiUrl, setTokens } from '../api/client';
import {
  DEFAULT_ROLE_LABELS,
  DEFAULT_SETTINGS,
  PublicBranding,
  UserAccount,
} from '../types/crm';

interface AuthScreenProps {
  allowedDomain?: string;
  onAuthenticated: (user: UserAccount) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  allowedDomain = '',
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<
    'PMO' | 'ASYSTENT' | 'TEREN' | 'PROJEKTANT'
  >('TEREN');
  const [branding, setBranding] = useState<PublicBranding>({
    appName: DEFAULT_SETTINGS.appName,
    appDescription: DEFAULT_SETTINGS.appDescription,
    companyName: DEFAULT_SETTINGS.companyName,
    logoUrl: DEFAULT_SETTINGS.logoUrl,
    allowedDomain: allowedDomain || DEFAULT_SETTINGS.allowedDomain,
    roleLabels: { ...DEFAULT_ROLE_LABELS },
  });

  useEffect(() => {
    let active = true;
    api.settings
      .getPublic()
      .then((data) => {
        if (!active || !data) return;
        setBranding({
          appName: data.appName || DEFAULT_SETTINGS.appName,
          appDescription:
            data.appDescription || DEFAULT_SETTINGS.appDescription,
          companyName: data.companyName || DEFAULT_SETTINGS.companyName,
          logoUrl: data.logoUrl || '',
          allowedDomain: data.allowedDomain || allowedDomain,
          roleLabels: {
            ...DEFAULT_ROLE_LABELS,
            ...(data.roleLabels || {}),
          },
        });
      })
      .catch(() => {
        // Fallback do domyślnych wartości brandingu
      });
    return () => {
      active = false;
    };
  }, [allowedDomain]);

  useEffect(() => {
    document.title = `${branding.appName} — ${branding.companyName}`;
  }, [branding.appName, branding.companyName]);

  const effectiveDomain = branding.allowedDomain || allowedDomain;
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [twoFactorTempToken, setTwoFactorTempToken] = useState<string | null>(
    null
  );
  const [twoFactorSetupData, setTwoFactorSetupData] = useState<{
    tempToken: string;
    qrCodeDataUrl: string;
    secret: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Podaj adres e-mail oraz hasło.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.auth.login(email.trim(), password);
      if ('requiresTwoFactorSetup' in res && res.requiresTwoFactorSetup) {
        setTwoFactorSetupData({
          tempToken: res.tempToken,
          qrCodeDataUrl: res.qrCodeDataUrl,
          secret: res.secret,
        });
        setTwoFactorCode('');
        setCopiedSecret(false);
        return;
      }
      if ('requiresTwoFactor' in res && res.requiresTwoFactor) {
        setTwoFactorTempToken(res.tempToken);
        setTwoFactorCode('');
        setInfoMsg(
          'Konto wymaga weryfikacji dwuetapowej. Wpisz 6-cyfrowy kod z aplikacji Authenticator.'
        );
        return;
      }
      if ('accessToken' in res) {
        setTokens(res.accessToken, res.refreshToken);
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Nie udało się połączyć z serwerem. Sprawdź, czy backend działa.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorSetupData) return;
    setErrorMsg(null);
    const cleaned = twoFactorCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMsg('Wpisz dokładnie 6 cyfr z aplikacji Microsoft / Google Authenticator.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.auth.login2faSetup(twoFactorSetupData.tempToken, cleaned);
      setTwoFactorSetupData(null);
      setTwoFactorCode('');
      setPassword('');
      setInfoMsg(
        res.message ||
          '2FA zostało aktywowane. Zaloguj się ponownie z użyciem kodu z aplikacji Authenticator.'
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Nie udało się aktywować 2FA.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorTempToken) return;
    setErrorMsg(null);
    const cleaned = twoFactorCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMsg('Wpisz dokładnie 6 cyfr z aplikacji Microsoft / Google Authenticator.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.auth.login2fa(twoFactorTempToken, cleaned);
      setTokens(res.accessToken, res.refreshToken);
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Nie udało się zweryfikować kodu 2FA.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!regName.trim() || !regEmail.trim() || !regPassword) {
      setErrorMsg('Uzupełnij imię i nazwisko, e-mail oraz hasło.');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg('Hasło musi mieć co najmniej 8 znaków.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.auth.register({
        name: regName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        role: regRole,
      });
      const isForeign = res.user?.isForeignDomain;
      setInfoMsg(
        isForeign
          ? `Wniosek rejestracyjny dla ${regEmail.trim()} został wysłany do Konsoli IT.${effectiveDomain ? ` Uwaga: adres spoza domeny @${effectiveDomain} został oznaczony do dodatkowej weryfikacji.` : ''}`
          : `Wniosek rejestracyjny dla ${regEmail.trim()} został wysłany. Zalogujesz się po zatwierdzeniu konta przez Administratora IT.`
      );
      setRegName('');
      setRegEmail('');
      setRegPassword('');
      setMode('login');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Nie udało się wysłać wniosku rejestracyjnego.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col lg:flex-row">
      {/* Lewy panel: branding */}
      <div className="relative lg:w-[44%] bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -right-20 w-96 h-96 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative space-y-6">
          <div className="inline-flex items-center gap-3">
            {branding.logoUrl ? (
              <img
                src={resolveApiUrl(branding.logoUrl)}
                alt={branding.appName}
                className="w-11 h-11 rounded-2xl object-contain bg-white/10 p-1 shadow-lg shadow-indigo-500/30 ring-1 ring-white/20 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/30 ring-1 ring-white/20 shrink-0">
                <Building2 className="w-6 h-6 text-white" />
              </div>
            )}
            <div>
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-300 block">
                {branding.companyName}
              </span>
              <h1 className="text-xl font-extrabold tracking-tight font-display">
                {branding.appName}
              </h1>
            </div>
          </div>

          <div className="space-y-3 pt-4">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight font-display">
              Zarządzanie działkami i zgodami właścicieli w terenie.
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-md">
              {branding.appDescription}
            </p>
          </div>
        </div>

        <div className="relative mt-10 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Domena firmowa:{' '}
            <strong className="text-slate-200 font-medium">
              @{effectiveDomain}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
            <ShieldCheck className="w-4 h-4" />
            JWT + RBAC + Audit Log
          </span>
        </div>
      </div>

      {/* Prawy panel: formularz logowania i rejestracji */}
      <div className="flex-1 bg-slate-50 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md space-y-6">
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/70 border border-slate-200/80 p-6 sm:p-8 space-y-5">
            <div className="flex gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Logowanie
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                }}
                className={`flex-1 py-2 text-sm font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                Rejestracja
              </button>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200/90 text-rose-800 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/90 text-emerald-800 text-xs flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{infoMsg}</span>
              </div>
            )}

            {mode === 'login' && twoFactorSetupData ? (
              <form onSubmit={handleTwoFactorSetupSubmit} className="space-y-4">
                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50/90 border border-amber-200">
                  <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Pierwsze logowanie — obowiązkowa konfiguracja 2FA
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                      Zeskanuj kod QR w aplikacji <strong>Microsoft Authenticator</strong> lub{' '}
                      <strong>Google Authenticator</strong>, a następnie wpisz 6-cyfrowy kod.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <img
                    src={twoFactorSetupData.qrCodeDataUrl}
                    alt="Kod QR konfiguracji 2FA"
                    className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
                  />
                  <div className="w-full space-y-1">
                    <p className="text-[11px] font-semibold text-slate-600 text-center">
                      Klucz ręczny (gdy nie możesz zeskanować QR):
                    </p>
                    <div className="flex items-center gap-1.5">
                      <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] text-slate-800 text-center break-all select-all">
                        {twoFactorSetupData.secret}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(twoFactorSetupData.secret);
                          setCopiedSecret(true);
                          setTimeout(() => setCopiedSecret(false), 1800);
                        }}
                        className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 shrink-0"
                        title="Kopiuj klucz ręczny"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {copiedSecret && (
                      <p className="text-[11px] text-emerald-700 font-semibold text-center">
                        Skopiowano klucz do schowka.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    6-cyfrowy kod z aplikacji Authenticator
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    value={twoFactorCode}
                    onChange={(e) =>
                      setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 text-center text-xl font-bold tracking-[0.4em] font-mono text-slate-900 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                    placeholder="000000"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || twoFactorCode.length !== 6}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Aktywuj 2FA i przejdź do logowania
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorSetupData(null);
                    setTwoFactorCode('');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="w-full py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Wróć do logowania hasłem
                </button>
              </form>
            ) : mode === 'login' && twoFactorTempToken ? (
              <form onSubmit={handleTwoFactorSubmit} className="space-y-4">
                <div className="flex items-center gap-3 p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200/80">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Weryfikacja dwuetapowa (2FA)
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Otwórz Microsoft Authenticator lub Google Authenticator i wpisz 6-cyfrowy kod.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    6-cyfrowy kod z aplikacji Authenticator
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    value={twoFactorCode}
                    onChange={(e) =>
                      setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 text-center text-xl font-bold tracking-[0.4em] font-mono text-slate-900 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                    placeholder="000000"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || twoFactorCode.length !== 6}
                  className="w-full py-3 rounded-xl bg-slate-900 hover:bg-indigo-600 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Potwierdź kod i zaloguj
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorTempToken(null);
                    setTwoFactorCode('');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="w-full py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Wróć do logowania hasłem
                </button>
              </form>
            ) : mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Służbowy adres e-mail
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                      placeholder={effectiveDomain ? `imie.nazwisko@${effectiveDomain}` : 'imie.nazwisko@example.com'}
                    />
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Hasło
                  </label>
                  <div className="relative">
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                      placeholder="••••••••"
                    />
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-slate-900 hover:bg-indigo-600 disabled:opacity-60 text-white text-sm font-semibold shadow-sm hover:shadow-md active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Zaloguj się
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Imię i nazwisko
                  </label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                    placeholder="np. Jan Kowalski"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Służbowy adres e-mail
                  </label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                    placeholder={`jan.kowalski@${effectiveDomain}`}
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Adresy spoza domeny{' '}
                    <code className="font-mono text-slate-700">
                      @{effectiveDomain}
                    </code>{' '}
                    zostaną oznaczone alertem bezpieczeństwa w Konsoli IT.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Hasło (min. 8 znaków)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                    placeholder="Minimum 8 znaków"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Wnioskowana rola
                  </label>
                  <select
                    value={regRole}
                    onChange={(e) =>
                      setRegRole(
                        e.target.value as
                          | 'PMO'
                          | 'ASYSTENT'
                          | 'TEREN'
                          | 'PROJEKTANT'
                      )
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 transition"
                  >
                    <option value="TEREN">{branding.roleLabels.TEREN}</option>
                    <option value="ASYSTENT">
                      {branding.roleLabels.ASYSTENT}
                    </option>
                    <option value="PMO">{branding.roleLabels.PMO}</option>
                    <option value="PROJEKTANT">
                      {branding.roleLabels.PROJEKTANT}
                    </option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm hover:shadow-md transition-all flex items-center justify-center gap-2"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Wyślij wniosek do akceptacji IT
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
