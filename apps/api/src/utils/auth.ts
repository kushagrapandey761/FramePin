import crypto from 'node:crypto';
import type { CookieOptions, Request } from 'express';
import jwt from 'jsonwebtoken';

export const SESSION_COOKIE_NAME = 'fp_session';
const TOKEN_PREFIX = 'fp_live_';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be configured (at least 16 chars) in production');
  }
  return 'framepin-dev-only-jwt-secret-change-me';
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (expectedBuf.length !== derivedKey.length) return false;
  return crypto.timingSafeEqual(expectedBuf, derivedKey);
}

export interface SessionClaims {
  sub: string;
  email: string;
  tid?: string;
}

export function signSessionJwt(
  userId: string,
  email: string,
  tokenId?: string,
): string {
  const payload: SessionClaims = tokenId
    ? { sub: userId, email, tid: tokenId }
    : { sub: userId, email };
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: '7d',
  });
}

export function verifySessionJwt(token: string): SessionClaims | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.sub === 'string' &&
      typeof (decoded as Record<string, unknown>).email === 'string'
    ) {
      const record = decoded as Record<string, unknown>;
      return {
        sub: decoded.sub,
        email: record.email as string,
        ...(typeof record.tid === 'string' ? { tid: record.tid } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hashApiToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateApiToken(): {
  rawToken: string;
  prefix: string;
  tokenHash: string;
} {
  const secretPart = crypto.randomBytes(24).toString('hex');
  const rawToken = `${TOKEN_PREFIX}${secretPart}`;
  return {
    rawToken,
    prefix: `${rawToken.slice(0, 14)}...`,
    tokenHash: hashApiToken(rawToken),
  };
}

export function isApiTokenFormat(token: string): boolean {
  return token.startsWith(TOKEN_PREFIX);
}

export function generateShareToken(): string {
  return crypto.randomBytes(20).toString('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getSessionCookieOptions(req: Request): CookieOptions {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps =
    req.secure ||
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');

  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}
