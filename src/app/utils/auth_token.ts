import type { CookieOptions, Response } from 'express';
import { configs } from '../configs/index.js';
import { jwtHelpers } from './JWT.js';

export const ACCESS_TOKEN_COOKIE = 'access_token';

type TTokenAccount = {
  id: string;
  email: string | null;
  role: string;
};

export const issueAccessToken = (account: TTokenAccount): string =>
  jwtHelpers.generateToken(
    {
      accountId: account.id,
      email: account.email,
      role: account.role,
    },
    configs.jwt.access_token,
    configs.jwt.access_expires,
  );

export const accessTokenCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: configs.cookie.secure,
  sameSite: configs.cookie.same_site,
  path: '/',
});

export const setAccessTokenCookie = (res: Response, token: string): void => {
  res.cookie(ACCESS_TOKEN_COOKIE, token, {
    ...accessTokenCookieOptions(),
    maxAge: configs.jwt.access_expires_ms,
  });
};

export const clearAccessTokenCookie = (res: Response): void => {
  res.clearCookie(ACCESS_TOKEN_COOKIE, accessTokenCookieOptions());
};
