import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { detectMagicFileType } from '../lib/security';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../lib/storage';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';

const router = Router();

const DEFAULT_ROLE_LABELS: Record<string, string> = {
  PMO: 'Specjalista ds. PMO',
  ASYSTENT: 'Asystent',
  TEREN: 'Pracownik Terenowy',
  PROJEKTANT: 'Projektant',
  IT: 'Admin IT',
};

const LOGO_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const LOGO_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zbyt wiele prób przesłania pliku. Spróbuj ponownie za 15 minut.' },
});

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!LOGO_MIMES.has(file.mimetype) || !LOGO_EXTS.has(ext)) {
      cb(new Error('Niedozwolony typ pliku logo. Dozwolone wyłącznie: PNG, JPG, WEBP.'));
      return;
    }
    cb(null, true);
  },
});

const roleLabelsSchema = z.object({
  PMO: z.string().min(1).max(60),
  ASYSTENT: z.string().min(1).max(60),
  TEREN: z.string().min(1).max(60),
  PROJEKTANT: z.string().min(1).max(60),
  IT: z.string().min(1).max(60),
});

function isSafeLogoUrl(url: string): boolean {
  if (url === '') return true;
  if (/^\/api\/settings\/logo\/[a-zA-Z0-9._-]+$/.test(url)) return true;
  if (/^https:\/\/[^\s]+$/i.test(url)) return true;
  return false;
}

const settingsSchema = z.object({
  appName: z.string().min(1).max(120).optional(),
  appDescription: z.string().min(1).max(300).optional(),
  logoUrl: z
    .string()
    .max(500)
    .refine(isSafeLogoUrl, 'logoUrl może być pusty lub zaczynać się od /api/settings/logo/ albo https://')
    .optional(),
  roleLabels: roleLabelsSchema.optional(),
  slaMailDays: z.number().int().min(1).max(90).optional(),
  slaDesignerDays: z.number().int().min(1).max(90).optional(),
  slaFieldDays: z.number().int().min(1).max(90).optional(),
  companyName: z.string().min(1).max(120).optional(),
  defaultInvestor: z.string().min(1).max(80).optional(),
  allowedDomain: z.string().max(100).optional(),
  defaultWeatherCity: z.string().min(1).max(80).optional(),
  csvSeparator: z.enum([';', ',']).optional(),
  tableDensity: z.enum(['compact', 'comfortable']).optional(),
  showColumnTeryt: z.boolean().optional(),
  showColumnImportance: z.boolean().optional(),
  showColumnTrips: z.boolean().optional(),
});

function parseRoleLabels(jsonStr?: string | null): Record<string, string> {
  if (!jsonStr) return { ...DEFAULT_ROLE_LABELS };
  try {
    const parsed = JSON.parse(jsonStr);
    return { ...DEFAULT_ROLE_LABELS, ...parsed };
  } catch {
    return { ...DEFAULT_ROLE_LABELS };
  }
}

async function getOrCreateSettings() {
  return prisma.appSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });
}

// Publiczny endpoint brandingu (bez autoryzacji) dla ekranów logowania i rejestracji
router.get('/public', async (_req, res, next) => {
  try {
    const settings = await getOrCreateSettings();
    res.json({
      appName: settings.appName,
      appDescription: settings.appDescription,
      companyName: settings.companyName,
      logoUrl: settings.logoUrl,
      allowedDomain: settings.allowedDomain,
      roleLabels: parseRoleLabels(settings.roleLabelsJson),
    });
  } catch (err) {
    next(err);
  }
});

// Publiczny endpoint serwowania logo (bez ekspozycji całego katalogu uploads)
router.get('/logo/:filename', async (req, res, next) => {
  try {
    const safeName = path.basename(req.params.filename);
    if (!safeName || safeName !== req.params.filename || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      res.status(400).json({ error: 'Nieprawidłowa nazwa pliku logo.' });
      return;
    }

    const ext = path.extname(safeName).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
    };
    const contentType = mimeMap[ext];
    if (!contentType) {
      res.status(400).json({ error: 'Niedozwolony format pliku logo.' });
      return;
    }

    const buffer = await readStoredFile(`logos/${safeName}`);
    if (!buffer) {
      res.status(404).json({ error: 'Plik logo nie istnieje.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const settings = await getOrCreateSettings();
    res.json({
      settings: {
        ...settings,
        roleLabels: parseRoleLabels(settings.roleLabelsJson),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/logo',
  requireAuth,
  requireRole('IT'),
  uploadLimiter,
  logoUpload.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Nie przesłano pliku logo.' });
        return;
      }

      const detected = detectMagicFileType(req.file.buffer, ['png', 'jpg', 'webp']);
      if (!detected) {
        res.status(400).json({ error: 'Zawartość pliku nie odpowiada prawidłowemu obrazowi PNG, JPG ani WEBP.' });
        return;
      }

      const filename = `logo-${crypto.randomUUID()}.${detected}`;
      const mimeMap: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        webp: 'image/webp',
      };
      await saveStoredFile(`logos/${filename}`, req.file.buffer, mimeMap[detected]);

      const current = await getOrCreateSettings();
      const logoUrl = `/api/settings/logo/${filename}`;
      const updated = await prisma.appSettings.update({
        where: { id: 'default' },
        data: { logoUrl },
      });

      // Usuń poprzedni plik logo po zapisie nowego
      if (current.logoUrl.startsWith('/api/settings/logo/') || current.logoUrl.startsWith('/uploads/')) {
        const oldName = path.basename(current.logoUrl);
        if (oldName !== filename) {
          await deleteStoredFile(`logos/${oldName}`);
        }
      }

      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'IT_LOGO_UPDATED',
        `Zmieniono logo aplikacji: "${current.logoUrl || '(brak)'}" -> "${logoUrl}"`,
      );

      res.json({
        logoUrl,
        settings: {
          ...updated,
          roleLabels: parseRoleLabels(updated.roleLabelsJson),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.put('/', requireAuth, requireRole('IT', 'PMO'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = settingsSchema.parse(req.body);
    const current = await getOrCreateSettings();
    const currentRoleLabels = parseRoleLabels(current.roleLabelsJson);

    const sensitiveDiffs: string[] = [];
    if (data.appName !== undefined && data.appName !== current.appName) {
      sensitiveDiffs.push(`appName: "${current.appName}" -> "${data.appName}"`);
    }
    if (data.appDescription !== undefined && data.appDescription !== current.appDescription) {
      sensitiveDiffs.push(`appDescription: "${current.appDescription}" -> "${data.appDescription}"`);
    }
    if (data.companyName !== undefined && data.companyName !== current.companyName) {
      sensitiveDiffs.push(`companyName: "${current.companyName}" -> "${data.companyName}"`);
    }
    if (data.logoUrl !== undefined && data.logoUrl !== current.logoUrl) {
      sensitiveDiffs.push(`logoUrl: "${current.logoUrl || '(brak)'}" -> "${data.logoUrl}"`);
    }
    if (data.allowedDomain !== undefined && data.allowedDomain !== current.allowedDomain) {
      sensitiveDiffs.push(`allowedDomain: "${current.allowedDomain}" -> "${data.allowedDomain}"`);
    }
    if (
      data.roleLabels !== undefined &&
      JSON.stringify(data.roleLabels) !== JSON.stringify(currentRoleLabels)
    ) {
      sensitiveDiffs.push(`roleLabels: ${JSON.stringify(currentRoleLabels)} -> ${JSON.stringify(data.roleLabels)}`);
    }

    if (sensitiveDiffs.length > 0 && req.user!.role !== 'IT') {
      res.status(403).json({
        error: 'Tylko Admin IT może zmieniać nazwę aplikacji, opis, logo, nazwę firmy, domenę lub etykiety ról.',
      });
      return;
    }

    const { roleLabels, ...rest } = data;
    const updatePayload = {
      ...rest,
      roleLabelsJson: roleLabels ? JSON.stringify(roleLabels) : undefined,
    };

    const settings = await prisma.appSettings.upsert({
      where: { id: 'default' },
      update: updatePayload,
      create: { id: 'default', ...updatePayload },
    });

    if (sensitiveDiffs.length > 0) {
      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'IT_BRANDING_UPDATED',
        `Admin IT zmienił konfigurację marki/stanowisk: ${sensitiveDiffs.join('; ')}`,
      );
    } else {
      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'SETTINGS_UPDATE',
        `Zaktualizowano ustawienia operacyjne (SLA poczta: ${settings.slaMailDays}d, separator CSV: ${settings.csvSeparator})`,
      );
    }

    res.json({
      settings: {
        ...settings,
        roleLabels: parseRoleLabels(settings.roleLabelsJson),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
