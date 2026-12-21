import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

const rawAccessSecret = (process.env.JWT_ACCESS_SECRET || '').trim();
const rawRefreshSecret = (process.env.JWT_REFRESH_SECRET || '').trim();

const PLACEHOLDER_SECRET_FRAGMENTS = [
  'change-in-production',
  'your-secret',
  'example',
  'dev-access-secret',
  'dev-refresh-secret',
  'replace-with',
];

function isPlaceholderSecret(secret: string): boolean {
  const lower = secret.toLowerCase();
  return PLACEHOLDER_SECRET_FRAGMENTS.some((frag) => lower.includes(frag));
}

if (isProd) {
  if (rawAccessSecret.length < 32 || isPlaceholderSecret(rawAccessSecret)) {
    throw new Error('FATAL: JWT_ACCESS_SECRET musi być bezpiecznym kluczem (>=32 znaki) w trybie production.');
  }
  if (rawRefreshSecret.length < 32 || isPlaceholderSecret(rawRefreshSecret)) {
    throw new Error('FATAL: JWT_REFRESH_SECRET musi być bezpiecznym kluczem (>=32 znaki) w trybie production.');
  }
}

const rawCorsOrigins = process.env.CORS_ORIGINS ?? (isProd ? '' : 'http://localhost:5173,http://localhost:3000,http://localhost:8081');
const rawSameSite = (process.env.COOKIE_SAME_SITE || 'strict').trim().toLowerCase();
const cookieSameSite: 'strict' | 'lax' | 'none' =
  rawSameSite === 'none' || rawSameSite === 'lax' ? rawSameSite : 'strict';

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  isProd,
  jwtAccessSecret: rawAccessSecret || 'dev-access-secret-change-in-production-32ch',
  jwtRefreshSecret: rawRefreshSecret || 'dev-refresh-secret-change-in-production-32ch',
  twoFactorEncryptionKey: (process.env.TWO_FACTOR_ENCRYPTION_KEY || '').trim(),
  corsOrigins: rawCorsOrigins
    .split(',')
    .map((o) => o.trim())
    .filter((o) => Boolean(o) && (!isProd || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o))),
  cookieSameSite,
  supabaseUrl: (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  supabaseBucket: (process.env.SUPABASE_BUCKET || 'crm-files').trim(),
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_MB || 15) * 1024 * 1024,
  smtpHost: (process.env.SMTP_HOST || '').trim(),
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: (process.env.SMTP_USER || '').trim(),
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'CRM - Zgody <noreply@example.com>',
  appUrl: process.env.APP_URL || 'http://localhost:5173',
};
