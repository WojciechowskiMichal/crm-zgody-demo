import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Błąd walidacji danych wejściowych.',
      details: err.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    });
    return;
  }

  if (err instanceof Error && err.message.includes('Niedozwolony typ pliku')) {
    res.status(400).json({ error: err.message });
    return;
  }

  if (env.isProd) {
    console.error('Unhandled error:', err instanceof Error ? err.message : 'Unknown error');
  } else {
    console.error('Unhandled error:', err);
  }
  res.status(500).json({ error: 'Wewnętrzny błąd serwera.' });
}
