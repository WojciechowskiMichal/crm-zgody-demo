import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { sanitizeCSVCell } from '../lib/security';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth, requireRole('IT'));

router.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 200), 1000);
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: Number.isFinite(limit) && limit > 0 ? limit : 200,
    });
    res.json({ logs });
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

router.get('/export', csvExportLimiter, async (req: AuthenticatedRequest, res, next) => {
  try {
    const [logs, settings] = await Promise.all([
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      prisma.appSettings.findUnique({ where: { id: 'default' } }),
    ]);

    const sep = settings?.csvSeparator === ',' ? ',' : ';';
    const headers = ['ID', 'Data', 'Aktor', 'Rola', 'Akcja', 'Szczegóły'];
    const lines = [headers.map(sanitizeCSVCell).join(sep)];

    for (const log of logs) {
      lines.push(
        [
          log.id,
          log.createdAt.toISOString(),
          log.actorName,
          log.actorRole,
          log.action,
          log.details,
        ]
          .map(sanitizeCSVCell)
          .join(sep),
      );
    }

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'AUDIT_CSV_EXPORT',
      `Wyeksportowano ${logs.length} wpisów Audit Log do pliku CSV`,
    );

    const bom = '\uFEFF';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="crm-zgody-audit-logs.csv"');
    res.send(bom + lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

export default router;
