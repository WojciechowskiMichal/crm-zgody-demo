import { prisma } from './prisma';

export async function writeAuditLog(
  actorName: string,
  actorRole: string,
  action: string,
  details: string,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorName,
      actorRole,
      action,
      details,
    },
  });
}
