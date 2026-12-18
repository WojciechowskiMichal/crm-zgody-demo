import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

const createTripSchema = z.object({
  projectId: z.string().min(1),
  locality: z.string().min(1).max(120),
  dateFrom: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  dateTo: z.string().datetime().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  plotIds: z.array(z.string()).default([]),
});

const updateTripSchema = createTripSchema.partial().omit({ projectId: true });

router.get('/', async (req, res, next) => {
  try {
    const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
    const trips = await prisma.trip.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { dateFrom: 'asc' },
    });

    res.json({
      trips: trips.map((t) => ({
        ...t,
        plotIds: JSON.parse(t.plotIds || '[]'),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('PMO', 'ASYSTENT', 'TEREN', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = createTripSchema.parse(req.body);
    const project = await prisma.project.findUnique({ where: { id: data.projectId } });
    if (!project) {
      res.status(404).json({ error: 'Projekt nie istnieje.' });
      return;
    }

    if (data.plotIds.length > 0) {
      const validPlotsCount = await prisma.plot.count({
        where: { id: { in: data.plotIds }, projectId: data.projectId },
      });
      if (validPlotsCount !== data.plotIds.length) {
        res.status(400).json({ error: 'Część wybranych działek nie należy do aktywnego projektu.' });
        return;
      }
    }

    const trip = await prisma.trip.create({
      data: {
        projectId: data.projectId,
        locality: data.locality.trim(),
        dateFrom: new Date(data.dateFrom),
        dateTo: new Date(data.dateTo),
        plotIds: JSON.stringify(data.plotIds),
        createdById: req.user!.id,
      },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'TRIP_CREATE',
      `Zaplanowano wyjazd: ${trip.locality} (${data.plotIds.length} działek)`,
    );

    res.status(201).json({ trip: { ...trip, plotIds: data.plotIds } });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('PMO', 'ASYSTENT', 'TEREN', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const data = updateTripSchema.parse(req.body);
    const existing = await prisma.trip.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Wyjazd nie istnieje.' });
      return;
    }

    const updated = await prisma.trip.update({
      where: { id: existing.id },
      data: {
        locality: data.locality?.trim(),
        dateFrom: data.dateFrom ? new Date(data.dateFrom) : undefined,
        dateTo: data.dateTo ? new Date(data.dateTo) : undefined,
        plotIds: data.plotIds ? JSON.stringify(data.plotIds) : undefined,
      },
    });

    res.json({ trip: { ...updated, plotIds: JSON.parse(updated.plotIds || '[]') } });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('PMO', 'IT'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const existing = await prisma.trip.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Wyjazd nie istnieje.' });
      return;
    }
    await prisma.trip.delete({ where: { id: existing.id } });
    await writeAuditLog(req.user!.name, req.user!.role, 'TRIP_DELETE', `Usunięto wyjazd ${existing.locality}`);
    res.json({ message: 'Wyjazd został usunięty.' });
  } catch (err) {
    next(err);
  }
});

export default router;
