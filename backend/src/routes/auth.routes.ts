import { Request, Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import {
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  hashToken,
  isForeignEmailDomain,
  signAccessToken,
  signRefreshToken,
  signTwoFactorSetupToken,
  signTwoFactorTempToken,
  UserRole,
  verifyRefreshToken,
  verifyTwoFactorSetupToken,
  verifyTwoFactorTempToken,
} from '../lib/security';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { env } from '../config/env';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zbyt wiele prób logowania/rejestracji. Spróbuj ponownie za 15 minut.' },
});

const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zbyt wiele prób odświeżenia sesji. Spróbuj ponownie później.' },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const twoFactorLoginSchema = z.object({
  tempToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'Kod 2FA musi składać się z 6 cyfr.'),
});

const twoFactorCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Kod 2FA musi składać się z 6 cyfr.'),
});

const twoFactorDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'Kod 2FA (6 cyfr) jest wymagany.'),
});

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['PMO', 'ASYSTENT', 'TEREN', 'PROJEKTANT']).optional().default('TEREN'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

function getRefreshCookieOptions() {
  const isNone = env.cookieSameSite === 'none';
  return {
    httpOnly: true,
    secure: isNone ? true : env.isProd,
    sameSite: env.cookieSameSite,
    path: '/api/auth',
  } as const;
}

function setRefreshCookie(res: any, token: string) {
  res.cookie('refreshToken', token, {
    ...getRefreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: any) {
  res.clearCookie('refreshToken', getRefreshCookieOptions());
}

function isMobileClient(req: Request): boolean {
  return String(req.headers['x-client-type'] || '').toLowerCase() === 'mobile';
}

function verifyCsrfForCookieEndpoint(req: Request): boolean {
  if (isMobileClient(req)) return true;

  const origin = req.headers.origin;
  if (origin) {
    return env.corsOrigins.includes(origin);
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      return env.corsOrigins.includes(refOrigin);
    } catch {
      return false;
    }
  }

  return Boolean(req.headers['x-requested-with']);
}

async function issueSessionTokens(
  req: Request,
  res: any,
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    status: string;
    isProtected: boolean;
    twoFactorEnabled: boolean;
    mustChangePassword: boolean;
  },
) {
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
  });
  const refreshToken = signRefreshToken(user.id);

  await prisma.$transaction([
    prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }),
  ]);

  setRefreshCookie(res, refreshToken);

  const responseBody: Record<string, unknown> = {
    accessToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      isProtected: user.isProtected,
      twoFactorEnabled: user.twoFactorEnabled,
      mustChangePassword: user.mustChangePassword,
    },
  };

  if (isMobileClient(req)) {
    responseBody.refreshToken = refreshToken;
  }

  return responseBody;
}

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      res.status(401).json({ error: 'Nieprawidłowy e-mail lub hasło.' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Nieprawidłowy e-mail lub hasło.' });
      return;
    }

    if (user.status === 'PENDING') {
      res.status(403).json({ error: 'Konto oczekuje na zatwierdzenie przez dział IT.' });
      return;
    }
    if (user.status === 'REJECTED') {
      res.status(403).json({ error: 'Wniosek o rejestrację został odrzucony.' });
      return;
    }
    if (user.status === 'SUSPENDED') {
      res.status(403).json({ error: 'Konto zostało zawieszone przez dział IT.' });
      return;
    }

    if (user.twoFactorEnabled) {
      const tempToken = signTwoFactorTempToken(user.id);
      res.json({ requiresTwoFactor: true, tempToken });
      return;
    }

    // Obowiązkowa konfiguracja 2FA przy pierwszym logowaniu
    const secret = speakeasy.generateSecret({
      name: `CRM - Zgody (${user.email})`,
      issuer: 'CRM - Zgody',
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        twoFactorSecret: encryptTwoFactorSecret(secret.base32),
        twoFactorEnabled: false,
      },
    });

    const qrCodeDataUrl = await QRCode.toDataURL(secret.otpauth_url || '');
    const tempToken = signTwoFactorSetupToken(user.id);

    res.json({
      requiresTwoFactorSetup: true,
      tempToken,
      qrCodeDataUrl,
      secret: secret.base32,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login/2fa-setup', authLimiter, async (req, res, next) => {
  try {
    const { tempToken, code } = twoFactorLoginSchema.parse(req.body);
    let payload: { sub: string; purpose: string };
    try {
      payload = verifyTwoFactorSetupToken(tempToken);
    } catch {
      res.status(401).json({ error: 'Token konfiguracji 2FA jest nieprawidłowy lub wygasł.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== 'ACTIVE' || !user.twoFactorSecret) {
      res.status(401).json({ error: 'Konfiguracja 2FA niedostępna dla tego konta.' });
      return;
    }

    const plainSecret = decryptTwoFactorSecret(user.twoFactorSecret);
    const verified = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: code,
      window: 1,
    });

    if (!verified) {
      res.status(400).json({ error: 'Nieprawidłowy 6-cyfrowy kod TOTP.' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: true },
    });

    await writeAuditLog(
      user.name,
      user.role,
      'TWO_FACTOR_FIRST_SETUP',
      `Ukończono obowiązkową konfigurację 2FA dla ${user.email}`,
    );

    res.json({
      setupComplete: true,
      message: '2FA zostało aktywowane. Zaloguj się ponownie z użyciem kodu z aplikacji Authenticator.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login/2fa', authLimiter, async (req, res, next) => {
  try {
    const { tempToken, code } = twoFactorLoginSchema.parse(req.body);
    let payload: { sub: string; purpose: string };
    try {
      payload = verifyTwoFactorTempToken(tempToken);
    } catch {
      res.status(401).json({ error: 'Token 2FA jest nieprawidłowy lub wygasł.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== 'ACTIVE' || !user.twoFactorEnabled || !user.twoFactorSecret) {
      res.status(401).json({ error: 'Weryfikacja 2FA niedostępna dla tego konta.' });
      return;
    }

    const plainSecret = decryptTwoFactorSecret(user.twoFactorSecret);
    const verified = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: code,
      window: 1,
    });

    if (!verified) {
      res.status(401).json({ error: 'Nieprawidłowy kod 2FA.' });
      return;
    }

    const session = await issueSessionTokens(req, res, user);
    await writeAuditLog(user.name, user.role, 'AUTH_LOGIN_2FA', `Zalogowano użytkownika ${user.email} (2FA)`);
    res.json(session);
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/setup', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }

    const secret = speakeasy.generateSecret({
      name: `CRM - Zgody (${user.email})`,
      issuer: 'CRM - Zgody',
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorSecret: encryptTwoFactorSecret(secret.base32) },
    });

    const otpauthUrl = secret.otpauth_url || '';
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    res.json({
      secret: secret.base32,
      otpauthUrl,
      qrCodeDataUrl,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/enable', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { code } = twoFactorCodeSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user || !user.twoFactorSecret) {
      res.status(400).json({ error: 'Najpierw wygeneruj sekret 2FA (/api/auth/2fa/setup).' });
      return;
    }

    const plainSecret = decryptTwoFactorSecret(user.twoFactorSecret);
    const verified = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: code,
      window: 1,
    });
    if (!verified) {
      res.status(400).json({ error: 'Nieprawidłowy 6-cyfrowy kod TOTP.' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: true },
    });

    await writeAuditLog(user.name, user.role, 'TWO_FACTOR_ENABLED', `Włączono 2FA dla ${user.email}`);
    res.json({ message: 'Weryfikacja dwuetapowa (2FA) została włączona.', twoFactorEnabled: true });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/disable', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.user!.role === 'IT' || req.user!.role === 'PMO') {
      res.status(403).json({
        error: 'Role IT oraz PMO nie mogą samodzielnie wyłączyć weryfikacji dwuetapowej (2FA).',
      });
      return;
    }

    const { password, code } = twoFactorDisableSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      res.status(401).json({ error: 'Nieprawidłowe hasło.' });
      return;
    }

    if (!user.twoFactorSecret) {
      res.status(400).json({ error: '2FA nie jest skonfigurowane na tym koncie.' });
      return;
    }

    const plainSecret = decryptTwoFactorSecret(user.twoFactorSecret);
    const validCode = speakeasy.totp.verify({
      secret: plainSecret,
      encoding: 'base32',
      token: code,
      window: 1,
    });
    if (!validCode) {
      res.status(400).json({ error: 'Nieprawidłowy kod 2FA.' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: false, twoFactorSecret: null },
    });

    await writeAuditLog(user.name, user.role, 'TWO_FACTOR_DISABLED', `Wyłączono 2FA dla ${user.email}`);
    res.json({ message: 'Weryfikacja dwuetapowa (2FA) została wyłączona.', twoFactorEnabled: false });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, email, password, role } = registerSchema.parse(req.body);
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      res.status(409).json({ error: 'Użytkownik o tym adresie e-mail już istnieje.' });
      return;
    }

    const settings = await prisma.appSettings.findUnique({ where: { id: 'default' } });
    const allowedDomain = settings?.allowedDomain ?? '';
    const isForeignDomain = isForeignEmailDomain(normalizedEmail, allowedDomain);
    const passwordHash = await bcrypt.hash(password, 12);

    const created = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        role,
        status: 'PENDING',
        isProtected: false,
        isForeignDomain,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        isForeignDomain: true,
        createdAt: true,
      },
    });

    await writeAuditLog(
      created.name,
      created.role,
      'USER_REGISTER',
      `Nowy wniosek rejestracyjny: ${created.email} (obca domena: ${isForeignDomain ? 'TAK' : 'NIE'})`,
    );

    res.status(201).json({
      message: 'Wniosek o rejestrację został wysłany i oczekuje na zatwierdzenie przez IT.',
      user: created,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', refreshLimiter, async (req, res) => {
  if (!verifyCsrfForCookieEndpoint(req)) {
    res.status(403).json({ error: 'Odrzucono żądanie odświeżenia sesji (ochrona CSRF).' });
    return;
  }

  try {
    const token = req.cookies?.refreshToken || (isMobileClient(req) ? req.body?.refreshToken : null);
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'Brak tokenu odświeżania.' });
      return;
    }

    const payload = verifyRefreshToken(token);
    const tokenHash = hashToken(token);

    const stored = await prisma.refreshToken.findFirst({
      where: {
        userId: payload.sub,
        tokenHash,
      },
      include: { user: true },
    });

    if (!stored) {
      res.status(401).json({ error: 'Token odświeżania jest nieważny.' });
      return;
    }

    // Wykrywanie ponownego użycia unieważnionego refresh tokena (reuse detection)
    if (stored.revokedAt !== null) {
      await prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(
        stored.user.name,
        stored.user.role,
        'SECURITY_REFRESH_REUSE',
        `Wykryto ponowne użycie unieważnionego refresh tokena dla ${stored.user.email} — unieważniono wszystkie sesje`,
      );
      clearRefreshCookie(res);
      res.status(401).json({ error: 'Wykryto naruszenie sesji. Zaloguj się ponownie.' });
      return;
    }

    if (stored.expiresAt <= new Date() || stored.user.status !== 'ACTIVE') {
      res.status(401).json({ error: 'Token odświeżania wygasł lub konto jest nieaktywne.' });
      return;
    }

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const newAccessToken = signAccessToken({
      sub: stored.user.id,
      email: stored.user.email,
      name: stored.user.name,
      role: stored.user.role as UserRole,
    });
    const newRefreshToken = signRefreshToken(stored.user.id);

    await prisma.refreshToken.create({
      data: {
        userId: stored.user.id,
        tokenHash: hashToken(newRefreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    setRefreshCookie(res, newRefreshToken);
    if (isMobileClient(req)) {
      res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
      return;
    }
    res.json({ accessToken: newAccessToken });
  } catch {
    res.status(401).json({ error: 'Nieprawidłowy token odświeżania.' });
  }
});

router.post('/logout', async (req, res) => {
  if (!verifyCsrfForCookieEndpoint(req)) {
    res.status(403).json({ error: 'Odrzucono żądanie wylogowania (ochrona CSRF).' });
    return;
  }

  const token = req.cookies?.refreshToken || (isMobileClient(req) ? req.body?.refreshToken : null);
  if (token && typeof token === 'string') {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearRefreshCookie(res);
  res.json({ message: 'Wylogowano pomyślnie.' });
});

router.post('/change-password', authLimiter, requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      res.status(400).json({ error: 'Obecne hasło jest nieprawidłowe.' });
      return;
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAuditLog(user.name, user.role, 'AUTH_PASSWORD_CHANGE', `Zmieniono hasło dla ${user.email}`);
    res.json({ message: 'Hasło zostało zmienione. Zaloguj się ponownie.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        isProtected: true,
        twoFactorEnabled: true,
        mustChangePassword: true,
        lastLoginAt: true,
      },
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
