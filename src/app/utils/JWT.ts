import jwt, { type JwtPayload, type Secret, type SignOptions } from 'jsonwebtoken';

const generateToken = (payload: object, secret: Secret, expiresIn: string) => {
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    expiresIn,
  } as SignOptions);
};

const verifyToken = (token: string, secret: Secret): JwtPayload => {
  // Pinning the algorithm stops a token signed with "none" being accepted.
  return jwt.verify(token, secret, { algorithms: ['HS256'] }) as JwtPayload;
};

export const jwtHelpers = {
  generateToken,
  verifyToken,
};

export type JwtPayloadType = JwtPayload & {
  email: string | null;
  role: string;
  accountId: string;
  iat: number;
  exp: number;
};
export type JwtTokenType = string | JwtPayloadType | null;
