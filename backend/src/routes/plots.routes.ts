import { Router } from 'express';
import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { detectMagicFileType, sanitizePhone, stripJpegExif } from '../lib/security';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../lib/storage';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';
import { env } from '../config/env';

const router = Router();
router.use(requireAuth);

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zbyt wiele prób przesłania załączników. Spróbuj ponownie za 15 minut.' },
});

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxFileSizeBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_MIMES.has(file.mimetype) || !ALLOWED_EXTS.has(ext)) {
      cb(new Error('Niedozwolony typ pliku. Dozwolone: PDF, JPG, PNG, WEBP.'));
      return;
    }
    cb(null, true);
  },
});

const PLOT_STATUS_VALUES = [
  'W biurze',
  'W terenie',
  'Zgoda',
  'Zgoda Ustna',
  'Zgoda warunkowa',
  'Ośw. C',
  'Poczta',
  'Odmowa',
  'Po stronie Projektanta',
] as const;

const createPlotSchema = z.object({
  projectId: z.string().min(1),
  number: z.string().min(1).max(60),
  teryt: z.string().max(60).optional().default(''),
  locality: z.string().max(120).optional().default(''),
  address: z.string().max(200).optional().default(''),
  assignedDesignerId: z.string().nullable().optional(),
  importance: z.enum(['P1', 'P3']).optional().default('P1'),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH']).optional().default('NORMAL'),
  status: z.enum(PLOT_STATUS_VALUES).optional().default('W biurze'),
  isBlocked: z.boolean().optional().default(false),
  owners: z
    .array(
      z.object({
        name: z.string().min(1).max(120),
        phone: z.string().max(40).optional().default(''),
        address: z.string().max(250).optional().default(''),
        share: z.string().max(30).optional().default('1/1'),
        status: z.enum(PLOT_STATUS_VALUES).optional().default('W biurze'),
      }),
    )
    .optional()
    .default([]),
});

const updatePlotSchema = z.object({
  number: z.string().min(1).max(60).optional(),
  teryt: z.string().max(60).optional(),
  locality: z.string().max(120).optional(),
  address: z.string().max(200).optional(),
  assignedDesignerId: z.string().nullable().optional(),
  importance: z.enum(['P1', 'P3']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH']).optional(),
  status: z.enum(PLOT_STATUS_VALUES).optional(),
  isBlocked: z.boolean().optional(),
  manualTripsAdjustment: z.number().int().min(-100).max(1000).optional(),
});

const bulkPlotsSchema = z.object({
  projectId: z.string().min(1),
  plotIds: z.array(z.string().min(1)).min(1),
  status: z.enum(PLOT_STATUS_VALUES).optional(),
  isBlocked: z.boolean().optional(),
  assignedDesignerId: z.string().nullable().optional(),
});

const bulkDeletePlotsSchema = z.object({
  projectId: z.string().min(1),
  plotIds: z.array(z.string().min(1)).min(1),
});

const TRASH_RETENTION_DAYS = 30;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

async function purgeExpiredTrash(): Promise<void> {
  const cutoff = new Date(Date.now() - TRASH_RETENTION_MS);
  const expired = await prisma.plot.findMany({
    where: { deletedAt: { lt: cutoff } },
    select: {
      id: true,
      attachments: { select: { filePath: true } },
    },
  });
  if (expired.length === 0) return;

  for (const plot of expired) {
    for (const att of plot.attachments) {
      await deleteStoredFile(`attachments/${path.basename(att.filePath)}`).catch(() => {});
    }
  }

  await prisma.plot.deleteMany({
    where: {
      id: { in: expired.map((p) => p.id) },
    },
  });
}

const ownerSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().max(40).optional().default(''),
  address: z.string().max(250).optional().default(''),
  share: z.string().max(30).optional().default('1/1'),
  status: z.enum(PLOT_STATUS_VALUES).optional().default('W biurze'),
});

const noteSchema = z.object({
  type: z.enum(['WIZYTA', 'PMO', 'ASYSTENT', 'PROJEKTANT']).optional(),
  content: z.string().min(1).max(2000),
});

const shipmentCreateSchema = z.object({
  status: z.enum(['WYSLANO', 'AWIZOWANO', 'ODEBRANO', 'ZWROT']).optional().default('WYSLANO'),
  sentDate1: z.string().optional(),
  sentDate2: z.string().nullable().optional(),
});

const shipmentUpdateSchema = z.object({
  status: z.enum(['WYSLANO', 'AWIZOWANO', 'ODEBRANO', 'ZWROT']).optional(),
  sentDate1: z.string().optional(),
  sentDate2: z.string().nullable().optional(),
});

const designerTaskSchema = z.object({
  question: z.string().min(1).max(2000),
  assignedToId: z.string().nullable().optional(),
});

const resolveTaskSchema = z.object({
  resolution: z.string().min(1).max(2000),
});

router.get('/', async (req, res, next) => {
  try {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';

    const [plots, trips] = await Promise.all([
      prisma.plot.findMany({
        where: {
          projectId: projectId || undefined,
          status: status || undefined,
          deletedAt: null,
        },
        include: {
          owners: { orderBy: { createdAt: 'asc' } },
          notes: { orderBy: { createdAt: 'desc' } },
          shipments: { orderBy: { createdAt: 'desc' } },
          designerTasks: { orderBy: { createdAt: 'desc' } },
          attachments: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { number: 'asc' },
      }),
      prisma.trip.findMany({
        where: projectId ? { projectId } : undefined,
      }),
    ]);

    const enriched = plots
      .filter((p) => {
        if (!search) return true;
        const inNumber = p.number.toLowerCase().includes(search);
        const inTeryt = p.teryt.toLowerCase().includes(search);
        const inOwner = p.owners.some((o) => o.name.toLowerCase().includes(search));
        return inNumber || inTeryt || inOwner;
      })
      .map((p) => {
        const visitNotesCount = p.notes.filter((n) => n.type === 'WIZYTA').length;
        const scheduledTripsCount = trips.filter((t) => {
          const ids: string[] = JSON.parse(t.plotIds || '[]');
          return ids.includes(p.id);
        }).length;
        return {
          ...p,
          tripsCount: Math.max(0, visitNotesCount + scheduledTripsCount + p.manualTripsAdjustment),
        };
      });

    res.json({ plots: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/designers', async (_req, res, next) => {
  try {
    const designers = await prisma.user.findMany({
      where: { role: 'PROJEKTANT', status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, email: true },
    });
    res.json({ designers });
  } catch (err) {
    next(err);
  }
});

router.get('/trash', requireRole('PMO', 'IT'), async (req, res, next) => {
  try {
    await purgeExpiredTrash();
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const trashed = await prisma.plot.findMany({
      where: {
        deletedAt: { not: null },
        projectId: projectId || undefined,
      },
      include: {
        project: { select: { id: true, name: true, precinct: true } },
        owners: { orderBy: { createdAt: 'asc' } },
        _count: { select: { attachments: true, notes: true } },
      },
      orderBy: { deletedAt: 'desc' },
    });

    const now = Date.now();
    const plots = trashed.map((p) => {
      const deletedMs = p.deletedAt ? p.deletedAt.getTime() : now;
      const elapsedDays = Math.floor((now - deletedMs) / (24 * 60 * 60 * 1000));
      const daysLeft = Math.max(0, TRASH_RETENTION_DAYS - elapsedDays);
      return {
        ...p,
        daysLeft,
      };
    });

    res.json({ plots });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const plot = await prisma.plot.findUnique({
      where: { id: req.params.id },
      include: {
        owners: { orderBy: { createdAt: 'asc' } },
        notes: { orderBy: { createdAt: 'desc' } },
        shipments: { orderBy: { createdAt: 'desc' } },
        designerTasks: { orderBy: { createdAt: 'desc' } },
        attachments: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!plot || plot.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }
    res.json({ plot });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = createPlotSchema.parse(req.body);
    const project = await prisma.project.findUnique({ where: { id: data.projectId } });
    if (!project) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    let assignedDesignerId: string | null = null;
    let assignedDesignerName: string | null = null;
    if (data.assignedDesignerId) {
      const designer = await prisma.user.findFirst({
        where: { id: data.assignedDesignerId, role: 'PROJEKTANT', status: 'ACTIVE' },
        select: { id: true, name: true },
      });
      if (!designer) {
        res.status(400).json({ error: 'Wybrany projektant nie istnieje lub nie jest aktywny.' });
        return;
      }
      assignedDesignerId = designer.id;
      assignedDesignerName = designer.name;
    }

    const plot = await prisma.plot.create({
      data: {
        projectId: data.projectId,
        number: data.number.trim(),
        teryt: data.teryt.trim(),
        locality: data.locality.trim(),
        address: data.address.trim(),
        assignedDesignerId,
        assignedDesignerName,
        importance: data.importance,
        priority: data.priority,
        status: data.status,
        isBlocked: data.isBlocked,
        owners: {
          create: data.owners.map((o) => ({
            name: o.name.trim(),
            phone: sanitizePhone(o.phone),
            address: o.address.trim(),
            share: o.share.trim(),
            status: o.status,
          })),
        },
      },
      include: { owners: true },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_CREATE',
      `Dodano działkę ${plot.number} w projekcie ${project.name}`,
    );

    res.status(201).json({ plot });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('PMO', 'ASYSTENT', 'TEREN', 'PROJEKTANT', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = updatePlotSchema.parse(req.body);
    const existing = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    if (
      ['TEREN', 'ASYSTENT', 'PROJEKTANT'].includes(req.user!.role) &&
      (data.number !== undefined ||
        data.teryt !== undefined ||
        data.locality !== undefined ||
        data.address !== undefined ||
        data.importance !== undefined ||
        data.isBlocked !== undefined)
    ) {
      res.status(403).json({ error: 'Brak uprawnień do zmiany numeru, TERYT, adresu, ważności lub blokady działki.' });
      return;
    }

    if (
      ['TEREN', 'PROJEKTANT'].includes(req.user!.role) &&
      data.assignedDesignerId !== undefined
    ) {
      res.status(403).json({ error: 'Brak uprawnień do przypisywania projektanta.' });
      return;
    }

    let designerPatch: { assignedDesignerId?: string | null; assignedDesignerName?: string | null } = {};
    if (data.assignedDesignerId !== undefined) {
      if (!data.assignedDesignerId) {
        designerPatch = { assignedDesignerId: null, assignedDesignerName: null };
      } else {
        const designer = await prisma.user.findFirst({
          where: { id: data.assignedDesignerId, role: 'PROJEKTANT', status: 'ACTIVE' },
          select: { id: true, name: true },
        });
        if (!designer) {
          res.status(400).json({ error: 'Wybrany projektant nie istnieje lub nie jest aktywny.' });
          return;
        }
        designerPatch = { assignedDesignerId: designer.id, assignedDesignerName: designer.name };
      }
    }

    const updated = await prisma.plot.update({
      where: { id: existing.id },
      data: {
        ...data,
        locality: data.locality !== undefined ? data.locality.trim() : undefined,
        address: data.address !== undefined ? data.address.trim() : undefined,
        ...designerPatch,
        statusChangedAt: data.status && data.status !== existing.status ? new Date() : undefined,
      },
    });

    if (data.status && data.status !== existing.status) {
      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'PLOT_STATUS_CHANGE',
        `Działka ${existing.number}: "${existing.status}" -> "${data.status}"`,
      );
    }

    res.json({ plot: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    await purgeExpiredTrash();
    await prisma.plot.update({
      where: { id: existing.id },
      data: {
        deletedAt: new Date(),
        deletedByName: req.user!.name,
      },
    });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_TRASH',
      `Przeniesiono działkę ${existing.number} do Kosza (30 dni)`,
    );
    res.json({ message: 'Działka została przeniesiona do Kosza (30 dni na przywrócenie).' });
  } catch (err) {
    next(err);
  }
});

router.post('/bulk-delete', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, plotIds } = bulkDeletePlotsSchema.parse(req.body);
    const matchingCount = await prisma.plot.count({
      where: { id: { in: plotIds }, projectId, deletedAt: null },
    });
    if (matchingCount !== plotIds.length) {
      res.status(400).json({
        error: 'Akcja masowa odrzucona: część zaznaczonych działek nie istnieje lub jest już w Koszu.',
      });
      return;
    }

    await purgeExpiredTrash();
    await prisma.plot.updateMany({
      where: { id: { in: plotIds }, projectId, deletedAt: null },
      data: {
        deletedAt: new Date(),
        deletedByName: req.user!.name,
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_BULK_TRASH',
      `Przeniesiono ${plotIds.length} zaznaczonych działek w projekcie ${projectId} do Kosza (30 dni)`,
    );

    res.json({ deletedCount: plotIds.length });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/restore', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!existing || !existing.deletedAt) {
      res.status(404).json({ error: 'Działka nie znajduje się w Koszu.' });
      return;
    }

    const restored = await prisma.plot.update({
      where: { id: existing.id },
      data: {
        deletedAt: null,
        deletedByName: null,
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_RESTORE',
      `Przywrócono działkę ${existing.number} z Kosza`,
    );

    res.json({ plot: restored });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/permanent', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await prisma.plot.findUnique({
      where: { id: req.params.id },
      include: { attachments: { select: { filePath: true } } },
    });
    if (!existing || !existing.deletedAt) {
      res.status(404).json({ error: 'Działka nie znajduje się w Koszu.' });
      return;
    }

    for (const att of existing.attachments) {
      await deleteStoredFile(`attachments/${path.basename(att.filePath)}`).catch(() => {});
    }

    await prisma.plot.delete({ where: { id: existing.id } });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_DELETE_PERMANENT',
      `Trwale usunięto działkę ${existing.number} z Kosza`,
    );
    res.json({ message: 'Działka została trwale usunięta.' });
  } catch (err) {
    next(err);
  }
});

router.post('/bulk', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { projectId, plotIds, status, isBlocked, assignedDesignerId } = bulkPlotsSchema.parse(req.body);

    const matchingCount = await prisma.plot.count({
      where: { id: { in: plotIds }, projectId, deletedAt: null },
    });
    if (matchingCount !== plotIds.length) {
      res.status(400).json({
        error: 'Akcja masowa odrzucona: część zaznaczonych działek nie należy do aktywnego projektu lub jest w Koszu.',
      });
      return;
    }

    let designerBulkPatch: { assignedDesignerId?: string | null; assignedDesignerName?: string | null } = {};
    if (assignedDesignerId !== undefined) {
      if (!assignedDesignerId) {
        designerBulkPatch = { assignedDesignerId: null, assignedDesignerName: null };
      } else {
        const designer = await prisma.user.findFirst({
          where: { id: assignedDesignerId, role: 'PROJEKTANT', status: 'ACTIVE' },
          select: { id: true, name: true },
        });
        if (!designer) {
          res.status(400).json({ error: 'Wybrany projektant nie istnieje lub nie jest aktywny.' });
          return;
        }
        designerBulkPatch = { assignedDesignerId: designer.id, assignedDesignerName: designer.name };
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.plot.updateMany({
        where: { id: { in: plotIds }, projectId, deletedAt: null },
        data: {
          status: status ?? undefined,
          isBlocked: isBlocked ?? undefined,
          ...designerBulkPatch,
          statusChangedAt: status ? new Date() : undefined,
        },
      });

      if (status) {
        await tx.plotOwner.updateMany({
          where: { plotId: { in: plotIds } },
          data: { status },
        });
      }
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PLOT_BULK_UPDATE',
      `Masowa edycja ${plotIds.length} działek w projekcie ${projectId} (status: ${status ?? '-'}, blokada: ${isBlocked ?? '-'})`,
    );

    res.json({ updatedCount: plotIds.length });
  } catch (err) {
    next(err);
  }
});

// --- Owners ---
router.post('/:id/owners', requireRole('PMO', 'ASYSTENT', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = ownerSchema.parse(req.body);
    const plot = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!plot || plot.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    const owner = await prisma.plotOwner.create({
      data: {
        plotId: plot.id,
        name: data.name.trim(),
        phone: sanitizePhone(data.phone),
        address: data.address.trim(),
        share: data.share.trim(),
        status: data.status,
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'OWNER_ADD',
      `Dodano właściciela ${owner.name} do działki ${plot.number}`,
    );

    res.status(201).json({ owner });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/owners/:ownerId', requireRole('PMO', 'ASYSTENT', 'TEREN', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = ownerSchema.partial().parse(req.body);
    const owner = await prisma.plotOwner.findFirst({
      where: {
        id: req.params.ownerId,
        plotId: req.params.id,
        plot: { deletedAt: null },
      },
    });
    if (!owner) {
      res.status(404).json({ error: 'Właściciel nie istnieje dla tej działki.' });
      return;
    }

    if (
      req.user!.role === 'TEREN' &&
      (data.name !== undefined || data.share !== undefined || data.address !== undefined)
    ) {
      res.status(403).json({ error: 'Pracownik terenowy może aktualizować tylko status zgody i telefon właściciela.' });
      return;
    }

    const updated = await prisma.plotOwner.update({
      where: { id: owner.id },
      data: {
        name: data.name?.trim(),
        phone: data.phone !== undefined ? sanitizePhone(data.phone) : undefined,
        address: data.address !== undefined ? data.address.trim() : undefined,
        share: data.share?.trim(),
        status: data.status,
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'OWNER_UPDATE',
      `Zaktualizowano właściciela ${updated.name} (status: ${updated.status})`,
    );

    res.json({ owner: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/owners/:ownerId', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const owner = await prisma.plotOwner.findFirst({
      where: { id: req.params.ownerId, plotId: req.params.id },
    });
    if (!owner) {
      res.status(404).json({ error: 'Właściciel nie istnieje dla tej działki.' });
      return;
    }

    await prisma.plotOwner.delete({ where: { id: owner.id } });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'OWNER_DELETE',
      `Usunięto właściciela ${owner.name}`,
    );
    res.json({ message: 'Właściciel został usunięty.' });
  } catch (err) {
    next(err);
  }
});

// --- Notes ---
router.post('/:id/notes', async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = noteSchema.parse(req.body);
    const plot = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!plot || plot.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    const defaultType =
      req.user!.role === 'TEREN'
        ? 'WIZYTA'
        : req.user!.role === 'PROJEKTANT'
          ? 'PROJEKTANT'
          : req.user!.role === 'ASYSTENT'
            ? 'ASYSTENT'
            : 'PMO';

    const note = await prisma.plotNote.create({
      data: {
        plotId: plot.id,
        authorId: req.user!.id,
        authorName: req.user!.name,
        authorRole: req.user!.role,
        type: req.user!.role === 'TEREN' ? 'WIZYTA' : data.type || defaultType,
        content: data.content.trim(),
      },
    });

    res.status(201).json({ note });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/notes/:noteId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { content } = z.object({ content: z.string().min(1).max(2000) }).parse(req.body);
    const note = await prisma.plotNote.findFirst({
      where: { id: req.params.noteId, plotId: req.params.id },
    });
    if (!note) {
      res.status(404).json({ error: 'Notatka nie istnieje.' });
      return;
    }

    if (req.user!.role === 'TEREN' && (note.authorId !== req.user!.id || note.type !== 'WIZYTA')) {
      res.status(403).json({ error: 'Pracownik terenowy może edytować wyłącznie własne notatki z wizyt.' });
      return;
    }
    if (req.user!.role === 'PROJEKTANT' && note.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Projektant może edytować wyłącznie własne wpisy.' });
      return;
    }
    if (req.user!.role === 'ASYSTENT' && note.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Asystent może edytować wyłącznie własne wpisy.' });
      return;
    }

    const updated = await prisma.plotNote.update({
      where: { id: note.id },
      data: { content: content.trim() },
    });
    res.json({ note: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/notes/:noteId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const note = await prisma.plotNote.findFirst({
      where: { id: req.params.noteId, plotId: req.params.id },
    });
    if (!note) {
      res.status(404).json({ error: 'Notatka nie istnieje.' });
      return;
    }

    if (req.user!.role === 'TEREN' && (note.authorId !== req.user!.id || note.type !== 'WIZYTA')) {
      res.status(403).json({ error: 'Pracownik terenowy nie może usuwać notatek PMO ani cudzych wpisów.' });
      return;
    }
    if (req.user!.role === 'PROJEKTANT' && note.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Projektant nie może usuwać notatek PMO ani Terenu.' });
      return;
    }
    if (req.user!.role === 'ASYSTENT' && note.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Asystent może usuwać wyłącznie własne wpisy.' });
      return;
    }

    await prisma.plotNote.delete({ where: { id: note.id } });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'NOTE_DELETE',
      `Usunięto notatkę (${note.type}) z działki ${req.params.id}`,
    );

    res.json({ message: 'Notatka została usunięta.' });
  } catch (err) {
    next(err);
  }
});

// --- Postal Shipments ---
router.post('/:id/shipments', requireRole('PMO', 'ASYSTENT', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = shipmentCreateSchema.parse(req.body);
    const plot = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!plot || plot.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    const shipment = await prisma.postalShipment.create({
      data: {
        plotId: plot.id,
        status: data.status,
        sentDate1: data.sentDate1 ? new Date(data.sentDate1) : new Date(),
        sentDate2: data.sentDate2 ? new Date(data.sentDate2) : null,
      },
    });

    res.status(201).json({ shipment });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/shipments/:shipmentId', requireRole('PMO', 'ASYSTENT', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = shipmentUpdateSchema.parse(req.body);
    const existing = await prisma.postalShipment.findFirst({
      where: { id: req.params.shipmentId, plotId: req.params.id },
    });
    if (!existing) {
      res.status(404).json({ error: 'Przesyłka nie istnieje.' });
      return;
    }

    const updated = await prisma.postalShipment.update({
      where: { id: existing.id },
      data: {
        status: data.status,
        sentDate1: data.sentDate1 ? new Date(data.sentDate1) : undefined,
        sentDate2:
          data.sentDate2 === null ? null : data.sentDate2 ? new Date(data.sentDate2) : undefined,
      },
    });

    res.json({ shipment: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/shipments/:shipmentId', requireRole('PMO', 'IT'), async (req, res, next) => {
  try {
    const existing = await prisma.postalShipment.findFirst({
      where: { id: req.params.shipmentId, plotId: req.params.id },
    });
    if (!existing) {
      res.status(404).json({ error: 'Przesyłka nie istnieje.' });
      return;
    }
    await prisma.postalShipment.delete({ where: { id: existing.id } });
    res.json({ message: 'Przesyłka została usunięta.' });
  } catch (err) {
    next(err);
  }
});

// --- Designer Tasks ---
router.post('/:id/designer-tasks', requireRole('PMO', 'ASYSTENT', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const { question, assignedToId } = designerTaskSchema.parse(req.body);
    const plot = await prisma.plot.findUnique({ where: { id: req.params.id } });
    if (!plot || plot.deletedAt) {
      res.status(404).json({ error: 'Działka nie istnieje.' });
      return;
    }

    let resolvedAssignedId: string | null = null;
    let resolvedAssignedName: string | null = null;
    if (assignedToId) {
      const designer = await prisma.user.findFirst({
        where: { id: assignedToId, role: 'PROJEKTANT', status: 'ACTIVE' },
        select: { id: true, name: true },
      });
      if (!designer) {
        res.status(400).json({ error: 'Wybrany projektant nie istnieje lub nie jest aktywny.' });
        return;
      }
      resolvedAssignedId = designer.id;
      resolvedAssignedName = designer.name;
    }

    const [task] = await prisma.$transaction([
      prisma.designerTask.create({
        data: {
          plotId: plot.id,
          question: question.trim(),
          assignedToId: resolvedAssignedId,
          assignedToName: resolvedAssignedName,
          status: 'OPEN',
          createdById: req.user!.id,
          createdByName: req.user!.name,
        },
      }),
      prisma.plot.update({
        where: { id: plot.id },
        data: {
          status: 'Po stronie Projektanta',
          statusChangedAt: new Date(),
          ...(resolvedAssignedId
            ? {
                assignedDesignerId: resolvedAssignedId,
                assignedDesignerName: resolvedAssignedName,
              }
            : {}),
        },
      }),
    ]);

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'DESIGNER_TASK_CREATE',
      `Zlecono zadanie projektantowi dla działki ${plot.number}`,
    );

    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id/designer-tasks/:taskId/resolve',
  requireRole('PROJEKTANT', 'IT'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { resolution } = resolveTaskSchema.parse(req.body);
      const task = await prisma.designerTask.findFirst({
        where: { id: req.params.taskId, plotId: req.params.id },
      });
      if (!task) {
        res.status(404).json({ error: 'Zadanie projektanta nie istnieje.' });
        return;
      }

      const [updated] = await prisma.$transaction([
        prisma.designerTask.update({
          where: { id: task.id },
          data: {
            resolution: resolution.trim(),
            status: 'RESOLVED',
            resolvedById: req.user!.id,
            resolvedByName: req.user!.name,
            resolvedAt: new Date(),
          },
        }),
        prisma.plot.update({
          where: { id: req.params.id },
          data: { status: 'W biurze', statusChangedAt: new Date() },
        }),
      ]);

      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'DESIGNER_TASK_RESOLVE',
        `Rozwiązano zadanie projektanta dla działki ${req.params.id}; przywrócono status "W biurze"`,
      );

      res.json({ task: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/:id/designer-tasks/:taskId',
  requireRole('PMO', 'ASYSTENT', 'IT'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const task = await prisma.designerTask.findFirst({
        where: { id: req.params.taskId, plotId: req.params.id },
      });
      if (!task) {
        res.status(404).json({ error: 'Zadanie projektanta nie istnieje.' });
        return;
      }

      if (
        req.user!.role === 'ASYSTENT' &&
        task.createdById !== req.user!.id
      ) {
        res.status(403).json({
          error: 'Asystent może usuwać wyłącznie własne zlecenia do projektanta.',
        });
        return;
      }

      await prisma.designerTask.delete({ where: { id: task.id } });

      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'DESIGNER_TASK_DELETE',
        `Usunięto zlecenie projektanta dla działki ${req.params.id}`,
      );

      res.json({ message: 'Zlecenie projektanta zostało usunięte.' });
    } catch (err) {
      next(err);
    }
  },
);

// --- Attachments ---
router.post(
  '/:id/attachments',
  uploadLimiter,
  upload.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Nie przesłano pliku.' });
        return;
      }

      const detected = detectMagicFileType(req.file.buffer, ['png', 'jpg', 'webp', 'pdf']);
      if (!detected) {
        res.status(400).json({ error: 'Zawartość pliku nie odpowiada prawidłowemu plikowi PDF, JPG, PNG ani WEBP.' });
        return;
      }

      const plot = await prisma.plot.findUnique({ where: { id: req.params.id } });
      if (!plot) {
        res.status(404).json({ error: 'Działka nie istnieje.' });
        return;
      }

      const cleanBuffer =
        detected === 'jpg' ? stripJpegExif(req.file.buffer) : req.file.buffer;
      const storedFilename = `${crypto.randomUUID()}.${detected}`;
      await saveStoredFile(`attachments/${storedFilename}`, cleanBuffer, req.file.mimetype);

      const attachment = await prisma.attachment.create({
        data: {
          plotId: plot.id,
          name: path.basename(req.file.originalname),
          mimeType: req.file.mimetype,
          filePath: storedFilename,
          sizeBytes: cleanBuffer.length,
          uploadedById: req.user!.id,
        },
      });

      await writeAuditLog(
        req.user!.name,
        req.user!.role,
        'ATTACHMENT_UPLOAD',
        `Dodano załącznik "${attachment.name}" do działki ${plot.number}`,
      );

      res.status(201).json({
        attachment: {
          ...attachment,
          url: `/api/plots/attachments/${storedFilename}`,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

async function sendProtectedAttachment(
  res: any,
  attachment: { filePath: string; name: string; mimeType: string },
) {
  const safeStoredName = path.basename(attachment.filePath);
  const buffer = await readStoredFile(`attachments/${safeStoredName}`);
  if (!buffer) {
    res.status(404).json({ error: 'Plik nie istnieje w storage.' });
    return;
  }

  const safeDownloadName = path.basename(attachment.name).replace(/["\r\n]/g, '_');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  res.send(buffer);
}

router.get('/attachments/:filename', async (req, res, next) => {
  try {
    const safeName = path.basename(req.params.filename);
    if (!safeName || safeName !== req.params.filename) {
      res.status(400).json({ error: 'Nieprawidłowa nazwa załącznika.' });
      return;
    }

    const attachment = await prisma.attachment.findFirst({
      where: {
        OR: [{ filePath: safeName }, { filePath: `/uploads/${safeName}` }, { id: safeName }],
      },
    });
    if (!attachment) {
      res.status(404).json({ error: 'Załącznik nie istnieje.' });
      return;
    }

    await sendProtectedAttachment(res, attachment);
  } catch (err) {
    next(err);
  }
});

router.get('/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const attachment = await prisma.attachment.findUnique({
      where: { id: req.params.attachmentId },
    });
    if (!attachment) {
      res.status(404).json({ error: 'Załącznik nie istnieje.' });
      return;
    }

    await sendProtectedAttachment(res, attachment);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/attachments/:attachmentId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const attachment = await prisma.attachment.findFirst({
      where: { id: req.params.attachmentId, plotId: req.params.id },
    });
    if (!attachment) {
      res.status(404).json({ error: 'Załącznik nie istnieje.' });
      return;
    }

    if (
      !['PMO', 'IT'].includes(req.user!.role) &&
      attachment.uploadedById !== req.user!.id
    ) {
      res.status(403).json({ error: 'Brak uprawnień do usunięcia tego załącznika.' });
      return;
    }

    const safeStoredName = path.basename(attachment.filePath);
    await deleteStoredFile(`attachments/${safeStoredName}`);

    await prisma.attachment.delete({ where: { id: attachment.id } });
    res.json({ message: 'Załącznik został usunięty.' });
  } catch (err) {
    next(err);
  }
});

export default router;
