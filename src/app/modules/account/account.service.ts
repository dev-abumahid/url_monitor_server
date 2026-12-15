import bcrypt from 'bcrypt';
import type { Request } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../utils/app_error.js';
import { issueAccessToken } from '../../utils/auth_token.js';
import type { JwtPayloadType } from '../../utils/JWT.js';
import { BCRYPT_ROUNDS, INVALID_CREDENTIALS } from './account.constant.js';

const normalizeEmail = (email: unknown): string =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

let dummyHash: Promise<string> | null = null;

/**
 * Compared against when the account does not exist, so a missing email takes
 * as long as a wrong password and response times reveal nothing.
 */
const getDummyHash = (): Promise<string> =>
  (dummyHash ??= bcrypt.hash('url-monitor-timing-equalizer', BCRYPT_ROUNDS));

const login_user_into_db = async (req: Request) => {
  const payload = req.body as { email: string; password: string };
  const account = await prisma.account.findUnique({
    where: { email: normalizeEmail(payload.email) },
  });

  const hash = account?.password ?? (await getDummyHash());
  const isPasswordMatch = await bcrypt.compare(payload.password, hash);

  if (
    !account ||
    !account.password ||
    !isPasswordMatch ||
    account.isDeleted ||
    account.role !== 'ADMIN'
  ) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  return {
    accessToken: issueAccessToken(account),
    account: { id: account.id, email: account.email, role: account.role },
  };
};

const get_user_account_from_db = async (req: Request) => {
  const user = req.user as JwtPayloadType;

  const account = await prisma.account.findUnique({
    where: { id: user.accountId },
    select: {
      id: true,
      email: true,
      role: true,
      isDeleted: true,
      createdAt: true,
      profile: { select: { fullName: true } },
    },
  });

  if (!account || account.isDeleted) {
    throw new AppError('You are not authorize!!', 401);
  }

  const { isDeleted: _isDeleted, ...safeAccount } = account;
  return safeAccount;
};

const change_password_into_db = async (req: Request) => {
  const user = req.user as JwtPayloadType;
  const payload = req.body as { oldPassword: string; newPassword: string };

  if (payload.oldPassword === payload.newPassword) {
    throw new AppError('Old and new password are same, Please provide different password', 400);
  }

  const account = await prisma.account.findUnique({ where: { id: user.accountId } });
  if (!account || account.isDeleted || !account.password) {
    throw new AppError('Account not found!!', 404);
  }

  const isPasswordMatch = await bcrypt.compare(payload.oldPassword, account.password);
  if (!isPasswordMatch) {
    // 400, not 401: the session is fine, only the submitted field is wrong.
    throw new AppError('Current password is incorrect', 400, [
      { path: 'oldPassword', message: 'Current password is incorrect' },
    ]);
  }

  await prisma.account.update({
    where: { id: account.id },
    data: { password: await bcrypt.hash(payload.newPassword, BCRYPT_ROUNDS) },
  });

  return '';
};

export const account_services = {
  login_user_into_db,
  get_user_account_from_db,
  change_password_into_db,
};
