import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export type UserRole = 'PMO' | 'ASYSTENT' | 'TEREN' | 'PROJEKTANT' | 'IT';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, { expiresIn: '15m' });
}

export function signRefreshToken(userId: string): string {
  return jwt.sign({ sub: userId, jti: crypto.randomUUID() }, env.jwtRefreshSecret, {
    expiresIn: '7d',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
}

export function verifyRefreshToken(token: string): { sub: string } {
  return jwt.verify(token, env.jwtRefreshSecret) as { sub: string };
}

export function signTwoFactorTempToken(userId: string): string {
  return jwt.sign({ sub: userId, purpose: '2fa_verify' }, env.jwtAccessSecret, {
    expiresIn: '5m',
  });
}

export function verifyTwoFactorTempToken(token: string): { sub: string; purpose: string } {
  const decoded = jwt.verify(token, env.jwtAccessSecret) as { sub: string; purpose?: string };
  if (decoded.purpose !== '2fa_verify') {
    throw new Error('Invalid 2FA token purpose');
  }
  return { sub: decoded.sub, purpose: decoded.purpose };
}

export function signTwoFactorSetupToken(userId: string): string {
  return jwt.sign({ sub: userId, purpose: '2fa_setup' }, env.jwtAccessSecret, {
    expiresIn: '10m',
  });
}

export function verifyTwoFactorSetupToken(token: string): { sub: string; purpose: string } {
  const decoded = jwt.verify(token, env.jwtAccessSecret) as { sub: string; purpose?: string };
  if (decoded.purpose !== '2fa_setup') {
    throw new Error('Invalid 2FA setup token purpose');
  }
  return { sub: decoded.sub, purpose: decoded.purpose };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getTwoFactorAesKey(): Buffer {
  const raw = env.twoFactorEncryptionKey || env.jwtAccessSecret;
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptTwoFactorSecret(plainSecret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getTwoFactorAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTwoFactorSecret(storedSecret: string): string {
  if (!storedSecret.startsWith('enc:v1:')) {
    // Kompatybilność wsteczna z niezaszyfrowanymi sekretami dev
    return storedSecret;
  }
  const parts = storedSecret.split(':');
  if (parts.length !== 5) {
    throw new Error('Nieprawidłowy format zaszyfrowanego sekretu 2FA.');
  }
  const iv = Buffer.from(parts[2], 'hex');
  const tag = Buffer.from(parts[3], 'hex');
  const ciphertext = Buffer.from(parts[4], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getTwoFactorAesKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export type AllowedMagicType = 'png' | 'jpg' | 'webp' | 'pdf';

export function detectMagicFileType(
  buffer: Buffer,
  allowed: AllowedMagicType[],
): AllowedMagicType | null {
  if (
    allowed.includes('png') &&
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    allowed.includes('jpg') &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'jpg';
  }
  if (
    allowed.includes('webp') &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (
    allowed.includes('pdf') &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return 'pdf';
  }
  return null;
}

/**
 * Usuwa segmenty APP1 (EXIF/GPS/XMP) oraz COM z bufora JPEG bez utraty jakości obrazu.
 */
export function stripJpegExif(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return buffer;
  }

  const chunks: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;

  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    const marker = buffer[offset + 1];
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(buffer.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }

    if (offset + 4 > buffer.length) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    const segLength = buffer.readUInt16BE(offset + 2);
    const segEnd = offset + 2 + segLength;
    if (segLength < 2 || segEnd > buffer.length) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    if (marker !== 0xe1 && marker !== 0xfe) {
      chunks.push(buffer.subarray(offset, segEnd));
    }
    offset = segEnd;
  }

  return Buffer.concat(chunks);
}

export function isForeignEmailDomain(email: string, allowedDomain: string): boolean {
  const cleanAllowed = allowedDomain.trim().toLowerCase().replace(/^@/, '');
  if (!cleanAllowed) return false;
  const normalizedEmail = email.trim().toLowerCase();
  const domain = normalizedEmail.split('@')[1] || '';
  return domain !== cleanAllowed;
}

/**
 * Neutralizes CSV Formula Injection (Excel / LibreOffice Calc)
 * and properly escapes quotes and newlines.
 */
export function sanitizeCSVCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const cleaned = raw.replace(/[\r\n]+/g, ' ').trim();
  const dangerousStart = /^[=+\-@\t\r]/;
  const neutralized = dangerousStart.test(cleaned) ? `'${cleaned}` : cleaned;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function sanitizePhone(phone: string): string {
  return phone.replace(/[^0-9+]/g, '');
}
