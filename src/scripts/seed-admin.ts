import { configs } from '../app/configs/index.js';
import { logger } from '../app/lib/logger.js';
import { prisma } from '../app/lib/prisma.js';
import { SeedAdminError, seedAdmin } from '../app/modules/account/account.seed.js';

const MESSAGES = {
  created: 'Admin account created',
  updated: 'Admin account updated',
  unchanged: 'Admin account already exists, nothing to change',
} as const;

const main = async () => {
  const result = await seedAdmin({
    email: configs.admin.email,
    password: configs.admin.password,
    resetPassword: process.argv.includes('--reset-password'),
  });

  logger.info({ email: configs.admin.email?.trim().toLowerCase() }, MESSAGES[result]);
};

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    if (error instanceof SeedAdminError) {
      logger.error(error.message);
    } else {
      logger.error({ err: error }, 'Seeding the admin account failed');
    }
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
