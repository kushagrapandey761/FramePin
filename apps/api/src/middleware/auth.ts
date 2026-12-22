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
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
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
      };
    }

    const claims = verifySessionJwt(token);
    if (!claims) return undefined;
    return {
      id: claims.sub,
      email: claims.email,
      authMethod: 'jwt',
    };
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken) {
    const claims = verifySessionJwt(cookieToken);
    if (!claims) return undefined;
    return {
      id: claims.sub,
      email: claims.email,
      authMethod: 'jwt',
    };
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
