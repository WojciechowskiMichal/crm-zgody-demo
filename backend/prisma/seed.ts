import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const adminEmail = process.env.ADMIN_INIT_EMAIL || 'admin@example.com';
  const adminPassword = process.env.ADMIN_INIT_PASSWORD || 'DemoAdmin!2026';
  const passwordHash = await bcrypt.hash(adminPassword, 12);

  await prisma.appSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      slaMailDays: 14,
      slaDesignerDays: 7,
      slaFieldDays: 7,
      companyName: 'Przykładowa Firma Sp. z o.o.',
      defaultInvestor: 'OPL',
      allowedDomain: '',
      defaultWeatherCity: 'Lwówek Śląski',
      csvSeparator: ';',
      tableDensity: 'compact',
      showColumnTeryt: true,
      showColumnImportance: true,
      showColumnTrips: true,
    },
  });

  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    await prisma.user.create({
      data: {
        name: 'Administrator Demo (Root IT)',
        email: adminEmail,
        passwordHash,
        role: 'IT',
        status: 'ACTIVE',
        isProtected: true,
        isForeignDomain: false,
      },
    });
  } else if (!existingAdmin.isProtected || existingAdmin.role !== 'IT' || existingAdmin.status !== 'ACTIVE') {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: {
        role: 'IT',
        status: 'ACTIVE',
        isProtected: true,
      },
    });
  }

  const projectCount = await prisma.project.count();
  if (projectCount === 0) {
    await prisma.project.create({
      data: {
        name: 'Obręb Bielanka',
        precinct: 'Bielanka',
        investor: 'OPL',
      },
    });
  }

  const auditCount = await prisma.auditLog.count();
  if (auditCount === 0) {
    await prisma.auditLog.create({
      data: {
        actorName: 'System Seed',
        actorRole: 'IT',
        action: 'SYSTEM_INIT',
        details: 'Zainicjalizowano bazę CRM-Zgody, ustawienia domyślne oraz chronione konto Root Admin IT.',
      },
    });
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
