import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { sanitizeCSVCell } from '../lib/security';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

const POSITIVE_CONSENT_STATUSES = new Set([
  'Zgoda',
  'Zgoda Ustna',
  'Zgoda warunkowa',
  'Ośw. C',
]);

const projectSchema = z.object({
  name: z.string().min(2).max(150),
  precinct: z.string().min(1).max(120),
  investor: z.string().min(1).max(80),
});

router.get('/', async (_req, res, next) => {
  try {
    const projects = await prisma.project.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        _count: { select: { plots: { where: { deletedAt: null } } } },
      },
    });
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = projectSchema.parse(req.body);
    const project = await prisma.project.create({
      data: {
        name: data.name.trim(),
        precinct: data.precinct.trim(),
        investor: data.investor.trim(),
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PROJECT_CREATE',
      `Utworzono projekt "${project.name}" (obręb: ${project.precinct}, inwestor: ${project.investor})`,
    );

    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = projectSchema.partial().parse(req.body);
    const existing = await prisma.project.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    const updated = await prisma.project.update({
      where: { id: existing.id },
      data: {
        name: data.name?.trim(),
        precinct: data.precinct?.trim(),
        investor: data.investor?.trim(),
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PROJECT_UPDATE',
      `Zaktualizowano projekt "${updated.name}"`,
    );

    res.json({ project: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const count = await prisma.project.count();
    if (count <= 1) {
      res.status(400).json({ error: 'Nie można usunąć ostatniego projektu w systemie.' });
      return;
    }

    const existing = await prisma.project.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    await prisma.project.delete({ where: { id: existing.id } });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'PROJECT_DELETE',
      `Usunięto projekt "${existing.name}"`,
    );

    res.json({ message: 'Projekt został usunięty.' });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/summary', async (req, res, next) => {
  try {
    const project = await prisma.project.findUnique({ where: { id: req.params.id } });
    if (!project) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    const [plots, trips, settings] = await Promise.all([
      prisma.plot.findMany({
        where: { projectId: project.id, deletedAt: null },
        include: { notes: true, shipments: true },
      }),
      prisma.trip.findMany({ where: { projectId: project.id } }),
      prisma.appSettings.findUnique({ where: { id: 'default' } }),
    ]);

    const slaMailDays = settings?.slaMailDays ?? 14;
    const slaDesignerDays = settings?.slaDesignerDays ?? 7;
    const slaFieldDays = settings?.slaFieldDays ?? 7;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    let consentsAll = 0;
    let inProgress = 0;
    let postal = 0;
    let refusal = 0;
    let designerTasks = 0;
    let slaAlertPlots = 0;
    let totalTrips = 0;

    for (const plot of plots) {
      if (POSITIVE_CONSENT_STATUSES.has(plot.status)) consentsAll += 1;
      else if (plot.status === 'W biurze' || plot.status === 'W terenie') inProgress += 1;
      else if (plot.status === 'Poczta') postal += 1;
      else if (plot.status === 'Odmowa') refusal += 1;
      else if (plot.status === 'Po stronie Projektanta') designerTasks += 1;

      const visitNotesCount = plot.notes.filter((n) => n.type === 'WIZYTA').length;
      const scheduledTripsCount = trips.filter((t) => {
        const ids: string[] = JSON.parse(t.plotIds || '[]');
        return ids.includes(plot.id);
      }).length;
      totalTrips += Math.max(0, visitNotesCount + scheduledTripsCount + plot.manualTripsAdjustment);

      const hasConsent = POSITIVE_CONSENT_STATUSES.has(plot.status);
      const hasMailSla =
        !hasConsent &&
        plot.shipments.some((s) => {
          if (s.status !== 'WYSLANO') return false;
          const refDate = s.sentDate2 || s.sentDate1;
          return (now - refDate.getTime()) / dayMs >= slaMailDays;
        });
      const hasDesignerSla =
        plot.status === 'Po stronie Projektanta' &&
        (now - plot.statusChangedAt.getTime()) / dayMs > slaDesignerDays;
      const hasFieldSla =
        (plot.status === 'W biurze' || plot.status === 'W terenie') &&
        (now - plot.updatedAt.getTime()) / dayMs > slaFieldDays;

      if (hasMailSla || hasDesignerSla || hasFieldSla) slaAlertPlots += 1;
    }

    res.json({
      summary: {
        projectId: project.id,
        totalPlots: plots.length,
        consentsAll,
        inProgress,
        postal,
        refusal,
        designerTasks,
        slaAlertPlots,
        totalTrips,
      },
    });
  } catch (err) {
    next(err);
  }
});

const csvExportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Zbyt wiele eksportów CSV. Spróbuj ponownie za 15 minut.' },
});

router.get('/:id/export-csv', csvExportLimiter, requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const project = await prisma.project.findUnique({ where: { id: req.params.id } });
    if (!project) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    const [plots, settings] = await Promise.all([
      prisma.plot.findMany({
        where: { projectId: project.id, deletedAt: null },
        include: { owners: true, notes: true, shipments: true },
        orderBy: { number: 'asc' },
      }),
      prisma.appSettings.findUnique({ where: { id: 'default' } }),
    ]);

    const sep = settings?.csvSeparator === ',' ? ',' : ';';
    const headers = [
      'Projekt',
      'Obręb',
      'Inwestor',
      'Nr działki',
      'TERYT',
      'Ważność',
      'Priorytet',
      'Status',
      'Blokada',
      'Właściciele',
      'Ostatnia notatka',
    ];

    const lines = [headers.map(sanitizeCSVCell).join(sep)];
    for (const p of plots) {
      const ownersText = p.owners.map((o) => `${o.name} (${o.share} - ${o.status})`).join(' | ');
      const lastNote = p.notes[p.notes.length - 1]?.content || '';
      const row = [
        project.name,
        project.precinct,
        project.investor,
        p.number,
        p.teryt,
        p.importance,
        p.priority,
        p.status,
        p.isBlocked ? 'TAK' : 'NIE',
        ownersText,
        lastNote,
      ];
      lines.push(row.map(sanitizeCSVCell).join(sep));
    }

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'CSV_EXPORT',
      `Wyeksportowano ${plots.length} działek z projektu "${project.name}" do CSV`,
    );

    const bom = '\uFEFF';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="crm-zgody-${project.id}.csv"`);
    res.send(bom + lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

export default router;
