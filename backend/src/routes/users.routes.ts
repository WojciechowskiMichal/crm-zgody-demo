import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { writeAuditLog } from '../lib/audit';
import { sendApprovalEmail } from '../lib/mailer';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requireRole('IT'));

const roleSchema = z.object({
  role: z.enum(['PMO', 'ASYSTENT', 'TEREN', 'PROJEKTANT', 'IT']),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128).optional(),
  mustChangePassword: z.boolean().optional().default(true),
});

router.get('/', async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        isProtected: true,
        isForeignDomain: true,
        twoFactorEnabled: true,
        mustChangePassword: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

async function approveUserHandler(req: AuthenticatedRequest, res: any, next: any) {
  try {
    const body = roleSchema.partial().parse(req.body || {});
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: {
        status: 'ACTIVE',
        role: body.role || target.role,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        isProtected: true,
        isForeignDomain: true,
      },
    });

    const emailNotification = await sendApprovalEmail({
      to: updated.email,
      name: updated.name,
      role: updated.role,
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_APPROVE',
      `Zatwierdzono konto ${updated.email} z rolą ${updated.role} (e-mail: ${
        emailNotification.sent ? 'wysłano' : emailNotification.reason
      })`,
    );

    res.json({ user: updated, emailNotification });
  } catch (err) {
    next(err);
  }
}

router.post('/:id/approve', approveUserHandler);
router.patch('/:id/approve', approveUserHandler);

router.patch('/:id/reject', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected) {
      res.status(403).json({ error: 'Konto Root Admin IT jest chronione przed odrzuceniem.' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { status: 'REJECTED' },
      select: { id: true, name: true, email: true, role: true, status: true },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_REJECT',
      `Odrzucono wniosek konta ${updated.email}`,
    );

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/role', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { role } = roleSchema.parse(req.body);
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected && role !== 'IT') {
      res.status(403).json({ error: 'Konto Root Admin IT jest chronione przed degradacją roli.' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { role },
      select: { id: true, name: true, email: true, role: true, status: true, isProtected: true },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_ROLE_CHANGE',
      `Zmieniono rolę ${updated.email} na ${updated.role}`,
    );

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reset-password', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { newPassword, mustChangePassword } = resetPasswordSchema.parse(req.body || {});
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected && target.id !== req.user!.id) {
      res.status(403).json({ error: 'Nie można zresetować hasła chronionego konta innego administratora.' });
      return;
    }

    const generated = !newPassword;
    const plainPassword =
      newPassword || crypto.randomBytes(10).toString('base64url').slice(0, 14);
    const passwordHash = await bcrypt.hash(plainPassword, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: target.id },
        data: { passwordHash, mustChangePassword },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'ADMIN_PASSWORD_RESET',
      `Zresetowano hasło dla ${target.email} (wymuszona zmiana: ${mustChangePassword ? 'TAK' : 'NIE'})`,
    );

    res.json({
      message: 'Hasło zostało zresetowane, a aktywne sesje unieważnione.',
      temporaryPassword: generated ? plainPassword : undefined,
      mustChangePassword,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/clear-password', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected && target.id !== req.user!.id) {
      res.status(403).json({ error: 'Nie można wyczyścić hasła chronionego konta innego administratora.' });
      return;
    }

    const randomUnrecoverable = crypto.randomBytes(48).toString('hex');
    const passwordHash = await bcrypt.hash(randomUnrecoverable, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: target.id },
        data: { passwordHash, mustChangePassword: true },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'ADMIN_PASSWORD_CLEARED',
      `Unieważniono hasło użytkownika ${target.email}; wymagany reset przez administratora IT`,
    );

    res.json({
      message: 'Hasło użytkownika zostało unieważnione, a sesje wyczyszczone. Użytkownik musi uzyskać nowe hasło od administratora IT.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/suspend', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected) {
      res.status(403).json({ error: 'Konto Root Admin IT jest chronione przed zawieszeniem.' });
      return;
    }

    const [updated] = await prisma.$transaction([
      prisma.user.update({
        where: { id: target.id },
        data: { status: 'SUSPENDED' },
        select: { id: true, name: true, email: true, role: true, status: true },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_SUSPEND',
      `Zawieszono konto ${updated.email} i unieważniono sesje`,
    );

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/activate', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { status: 'ACTIVE' },
      select: { id: true, name: true, email: true, role: true, status: true },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_ACTIVATE',
      `Aktywowano konto ${updated.email}`,
    );

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/reset-2fa', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected && target.id !== req.user!.id) {
      res.status(403).json({ error: 'Nie można wyłączyć 2FA chronionemu kontu innego administratora.' });
      return;
    }

    await prisma.user.update({
      where: { id: target.id },
      data: { twoFactorEnabled: false, twoFactorSecret: null },
    });

    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'ADMIN_2FA_RESET',
      `Awaryjnie wyłączono 2FA dla użytkownika ${target.email}`,
    );

    res.json({ message: 'Dwuetapowa weryfikacja (2FA) została awaryjnie wyłączona.' });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) {
      res.status(404).json({ error: 'Użytkownik nie istnieje.' });
      return;
    }
    if (target.isProtected) {
      res.status(403).json({ error: 'Nie można usunąć chronionego konta Root Admin IT.' });
      return;
    }
    if (target.id === req.user!.id) {
      res.status(400).json({ error: 'Nie możesz usunąć własnego aktywnego konta.' });
      return;
    }

    await prisma.user.delete({ where: { id: target.id } });
    await writeAuditLog(
      req.user!.name,
      req.user!.role,
      'USER_DELETE',
      `Usunięto użytkownika ${target.email}`,
    );

    res.json({ message: 'Użytkownik został usunięty.' });
  } catch (err) {
    next(err);
  }
});

export default router;
