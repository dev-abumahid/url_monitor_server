import bcrypt from 'bcrypt';
import { describe, expect, it } from 'vitest';
import { SeedAdminError, seedAdmin } from '../../src/app/modules/account/account.seed.js';
import { buildAccount, TEST_PASSWORD_HASH } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

const EMAIL = 'Owner@Example.com';
const PASSWORD = 'SuperSecret123';

const seedError = async (input: Parameters<typeof seedAdmin>[0]): Promise<SeedAdminError> => {
  const error = await seedAdmin(input).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(SeedAdminError);
  return error as SeedAdminError;
};

describe('seedAdmin', () => {
  it('creates a verified local admin with a bcrypt hash when none exists', async () => {
    const result = await seedAdmin({ email: EMAIL, password: PASSWORD });

    expect(result).toBe('created');
    expect(prismaMock.account.findUnique).toHaveBeenCalledWith({
      where: { email: 'owner@example.com' },
    });

    const [{ data }] = prismaMock.account.create.mock.calls[0];
    expect(data).toMatchObject({
      email: 'owner@example.com',
      role: 'ADMIN',
      isAccountVerified: true,
      profile: { create: { fullName: 'Admin' } },
    });
    expect(data.password).not.toBe(PASSWORD);
    expect(data.password).toMatch(/^\$2[aby]\$12\$/);
    expect(await bcrypt.compare(PASSWORD, data.password)).toBe(true);
  });

  it('does nothing when the admin already exists', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const result = await seedAdmin({ email: EMAIL, password: PASSWORD });

    expect(result).toBe('unchanged');
    expect(prismaMock.account.create).not.toHaveBeenCalled();
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it('promotes an existing account to admin without touching its password', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount({ role: 'USER' }));

    const result = await seedAdmin({ email: EMAIL, password: PASSWORD });

    expect(result).toBe('updated');
    const [{ where, data }] = prismaMock.account.update.mock.calls[0];
    expect(where).toEqual({ id: 'account-1' });
    expect(data).toMatchObject({ role: 'ADMIN', isDeleted: false, isAccountVerified: true });
    expect(data).not.toHaveProperty('password');
    expect(prismaMock.account.create).not.toHaveBeenCalled();
  });

  it('replaces the password only when asked to', async () => {
    prismaMock.account.findUnique.mockResolvedValue(buildAccount());

    const result = await seedAdmin({ email: EMAIL, password: PASSWORD, resetPassword: true });

    expect(result).toBe('updated');
    const [{ data }] = prismaMock.account.update.mock.calls[0];
    expect(data.password).not.toBe(TEST_PASSWORD_HASH);
    expect(await bcrypt.compare(PASSWORD, data.password)).toBe(true);
  });

  it('names every missing variable', async () => {
    const error = await seedError({ email: undefined, password: undefined });

    expect(error.errors).toEqual(['ADMIN_EMAIL is required', 'ADMIN_PASSWORD is required']);
    expect(prismaMock.account.findUnique).not.toHaveBeenCalled();
  });

  it('rejects a password shorter than 8 characters without echoing it', async () => {
    const error = await seedError({ email: EMAIL, password: 'short' });

    expect(error.message).toContain('ADMIN_PASSWORD');
    expect(error.message).not.toContain('short:');
    expect(error.errors).toEqual(['ADMIN_PASSWORD: Password must be at least 8 characters long']);
  });

  it('rejects an invalid email', async () => {
    const error = await seedError({ email: 'not-an-email', password: PASSWORD });

    expect(error.errors).toEqual(['ADMIN_EMAIL: A valid email address is required']);
  });
});
