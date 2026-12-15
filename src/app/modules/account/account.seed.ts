import bcrypt from 'bcrypt';
import z from 'zod';
import { prisma } from '../../lib/prisma.js';
import { BCRYPT_ROUNDS } from './account.constant.js';
import { account_validation } from './account.validation.js';

const seedInput = z.object({
  email: z.string('ADMIN_EMAIL is required').pipe(account_validation.email),
  password: z.string('ADMIN_PASSWORD is required').pipe(account_validation.password),
});

export type TSeedAdminInput = {
  email: string | undefined;
  password: string | undefined;
  resetPassword?: boolean;
};

export type TSeedAdminResult = 'created' | 'updated' | 'unchanged';

export class SeedAdminError extends Error {
  constructor(public readonly errors: string[]) {
    super(`Cannot seed the admin account:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
    this.name = 'SeedAdminError';
  }
}

export const seedAdmin = async ({
  email,
  password,
  resetPassword = false,
}: TSeedAdminInput): Promise<TSeedAdminResult> => {
  const parsed = seedInput.safeParse({ email, password });
  if (!parsed.success) {
    throw new SeedAdminError(
      parsed.error.issues.map((issue) => {
        const name = issue.path[0] === 'email' ? 'ADMIN_EMAIL' : 'ADMIN_PASSWORD';
        return issue.message.startsWith(name) ? issue.message : `${name}: ${issue.message}`;
      }),
    );
  }

  const existing = await prisma.account.findUnique({ where: { email: parsed.data.email } });

  if (!existing) {
    await prisma.account.create({
      data: {
        email: parsed.data.email,
        password: await bcrypt.hash(parsed.data.password, BCRYPT_ROUNDS),
        role: 'ADMIN',
        isAccountVerified: true,
        profile: { create: { fullName: 'Admin' } },
      },
      select: { id: true },
    });
    return 'created';
  }

  const needsPassword = resetPassword || !existing.password;
  const needsUpdate =
    needsPassword || existing.role !== 'ADMIN' || existing.isDeleted || !existing.isAccountVerified;

  if (!needsUpdate) return 'unchanged';

  await prisma.account.update({
    where: { id: existing.id },
    data: {
      role: 'ADMIN',
      isDeleted: false,
      isAccountVerified: true,
      ...(needsPassword && { password: await bcrypt.hash(parsed.data.password, BCRYPT_ROUNDS) }),
    },
    select: { id: true },
  });
  return 'updated';
};
