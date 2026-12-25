import type { NextFunction, Request, Response } from 'express';
import { ApiTokenModel } from '../models/ApiToken';
import { UserModel } from '../models/User';
import {
  hashApiToken,
  isApiTokenFormat,
  SESSION_COOKIE_NAME,
  verifySessionJwt,
} from '../utils/auth';
import { HttpError } from './errorHandler';

export interface AuthUser {
  id: string;
  email: string;
  authMethod: 'jwt' | 'api_token';
  tokenId?: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export async function resolveJwtUser(
  jwtToken: string,
): Promise<AuthUser | undefined> {
  const claims = verifySessionJwt(jwtToken);
  if (!claims) return undefined;

  // If this web session was created via an extension handoff, verify that its
  // linked ApiToken has not been revoked or signed out.
  if (claims.tid) {
    const activeToken = await ApiTokenModel.exists({
      _id: claims.tid,
      userId: claims.sub,
    });
    if (!activeToken) return undefined;
  }

  return {
    id: claims.sub,
    email: claims.email,
    authMethod: 'jwt',
    ...(claims.tid ? { tokenId: claims.tid } : {}),
  };
}

async function resolveAuth(req: Request): Promise<AuthUser | undefined> {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return undefined;

    if (isApiTokenFormat(token)) {
      const tokenHash = hashApiToken(token);
      const tokenDoc = await ApiTokenModel.findOne({ tokenHash }).lean();
      if (!tokenDoc) return undefined;

      const user = await UserModel.findById(tokenDoc.userId)
        .select('email')
        .lean();
      if (!user) return undefined;

      // Update lastUsedAt without blocking the upload/API request.
      void ApiTokenModel.updateOne(
        { _id: tokenDoc._id },
        { $set: { lastUsedAt: new Date() } },
      ).catch(() => undefined);

      return {
        id: user._id.toString(),
        email: user.email,
        authMethod: 'api_token',
        tokenId: tokenDoc._id.toString(),
      };
    }

    return resolveJwtUser(token);
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken) {
    return resolveJwtUser(cookieToken);
  }

  return undefined;
}

export function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  resolveAuth(req)
    .then((user) => {
      req.authUser = user;
      next();
    })
    .catch(next);
}

export function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  resolveAuth(req)
    .then((user) => {
      if (!user) {
        next(new HttpError(401, 'Authentication required'));
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(next);
}
