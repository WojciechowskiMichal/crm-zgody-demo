import { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { UserRole, verifyAccessToken } from '../lib/security';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    isProtected: boolean;
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    res.status(401).json({ error: 'Brak tokenu autoryzacyjnego.' });
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        isProtected: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      res.status(401).json({ error: 'Konto jest nieaktywne lub zablokowane.' });
      return;
    }

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as UserRole,
      isProtected: user.isProtected,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Nieprawidłowy lub wygasły token.' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Wymagane logowanie.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Brak uprawnień do wykonania tej operacji.' });
      return;
    }
    next();
  };
}
