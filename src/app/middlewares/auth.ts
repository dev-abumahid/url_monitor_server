import type { NextFunction, Request, Response } from 'express';
import { configs } from '../configs/index.js';
import { AppError } from '../utils/app_error.js';
import { ACCESS_TOKEN_COOKIE } from '../utils/auth_token.js';
import { jwtHelpers, type JwtPayloadType } from '../utils/JWT.js';

type Role = 'ADMIN' | 'USER';

/** Accepts both `Authorization: Bearer <token>` and the raw token. */
const extractToken = (req: Request): string | undefined => {
  const header = req.headers.authorization;
  if (header) {
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' ? value : header;
  }
  return req.cookies?.[ACCESS_TOKEN_COOKIE];
};

const auth = (...roles: Role[]) => {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractToken(req);
      if (!token) {
        throw new AppError('You are not authorize!!', 401);
      }

      const verifiedUser = jwtHelpers.verifyToken(token, configs.jwt.access_token);

      // No roles listed means "any authenticated user".
      if (roles.length && !roles.includes(verifiedUser.role as Role)) {
        throw new AppError('You do not have permission to access this resource', 403);
      }

      req.user = verifiedUser as JwtPayloadType;
      next();
    } catch (err) {
      next(err);
    }
  };
};

export default auth;
