import crypto from 'node:crypto';
import express, { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  CreateTokenSchema,
  LoginSchema,
  RegisterSchema,
  type ApiTokenDTO,
  type UserDTO,
} from '@framepin/shared';
import { ApiTokenModel, type ApiTokenDocument } from '../models/ApiToken';
import { HandoffCodeModel } from '../models/HandoffCode';
import { UserModel, type UserDocument } from '../models/User';
import { asyncHandler, HttpError } from '../middleware/errorHandler';
import {
  optionalAuth,
  requireAuth,
  resolveJwtUser,
} from '../middleware/auth';
import {
  generateApiToken,
  getSessionCookieOptions,
  hashApiToken,
  hashPassword,
  SESSION_COOKIE_NAME,
  signSessionJwt,
  verifyPassword,
} from '../utils/auth';

const router = Router();
const jsonParser = express.json({ limit: '1mb' });

function toUserDTO(user: UserDocument): UserDTO {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

function toTokenDTO(doc: ApiTokenDocument): ApiTokenDTO {
  return {
    id: doc._id.toString(),
    label: doc.label,
    prefix: doc.prefix,
    lastUsedAt: doc.lastUsedAt ? new Date(doc.lastUsedAt).toISOString() : null,
    createdAt: new Date(doc.createdAt).toISOString(),
  };
}

async function createUserAccount(input: {
  name: string;
  email: string;
  password: string;
}): Promise<UserDocument> {
  const existing = await UserModel.findOne({ email: input.email }).lean();
  if (existing) {
    throw new HttpError(409, 'An account with this email already exists');
  }
  const passwordHash = await hashPassword(input.password);
  return UserModel.create({
    name: input.name,
    email: input.email,
    passwordHash,
  });
}

async function verifyUserCredentials(input: {
  email: string;
  password: string;
}): Promise<UserDocument> {
  const user = await UserModel.findOne({ email: input.email });
  if (!user) {
    throw new HttpError(401, 'Invalid email or password');
  }
  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new HttpError(401, 'Invalid email or password');
  }
  return user;
}

async function issueApiTokenForUser(
  userId: Types.ObjectId,
  label: string,
): Promise<{ token: ApiTokenDTO; rawToken: string }> {
  const { rawToken, prefix, tokenHash } = generateApiToken();
  const doc = await ApiTokenModel.create({
    userId,
    label,
    prefix,
    tokenHash,
  });
  return { token: toTokenDTO(doc), rawToken };
}

router.post(
  '/register',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = RegisterSchema.parse(req.body);
    const user = await createUserAccount(input);

    const jwtToken = signSessionJwt(user._id.toString(), user.email);
    res.cookie(SESSION_COOKIE_NAME, jwtToken, getSessionCookieOptions(req));
    res.status(201).json({ user: toUserDTO(user) });
  }),
);

router.post(
  '/login',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const user = await verifyUserCredentials(input);

    const jwtToken = signSessionJwt(user._id.toString(), user.email);
    res.cookie(SESSION_COOKIE_NAME, jwtToken, getSessionCookieOptions(req));
    res.status(200).json({ user: toUserDTO(user) });
  }),
);

router.post(
  '/extension-register',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = RegisterSchema.parse(req.body);
    const user = await createUserAccount(input);
    const { token, rawToken } = await issueApiTokenForUser(
      user._id,
      'Chrome Extension',
    );

    res.status(201).json({
      user: toUserDTO(user),
      token,
      rawToken,
    });
  }),
);

router.post(
  '/extension-login',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const user = await verifyUserCredentials(input);
    const { token, rawToken } = await issueApiTokenForUser(
      user._id,
      'Chrome Extension',
    );

    res.status(200).json({
      user: toUserDTO(user),
      token,
      rawToken,
    });
  }),
);

router.post(
  '/extension-session-register',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = RegisterSchema.parse(req.body);
    const user = await createUserAccount(input);
    const jwtToken = signSessionJwt(user._id.toString(), user.email);

    res.status(201).json({
      user: toUserDTO(user),
      jwtToken,
    });
  }),
);

router.post(
  '/extension-session-login',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = LoginSchema.parse(req.body);
    const user = await verifyUserCredentials(input);
    const jwtToken = signSessionJwt(user._id.toString(), user.email);

    res.status(200).json({
      user: toUserDTO(user),
      jwtToken,
    });
  }),
);

/**
 * Extension-to-Web Auto-Sign-In:
 * 1. Extension (with Bearer ApiToken) requests a single-use 60s handoff code.
 */
router.post(
  '/handoff',
  requireAuth,
  jsonParser,
  asyncHandler(async (req, res) => {
    const { sessionToken } = z
      .object({ sessionToken: z.string().max(8192).optional() })
      .parse(req.body ?? {});
    if (sessionToken) {
      const sessionUser = await resolveJwtUser(sessionToken);
      if (sessionUser?.id === req.authUser!.id) {
        res.status(200).json({ reused: true });
        return;
      }
    }

    const rawCode = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 1000);

    await HandoffCodeModel.create({
      codeHash: hashApiToken(rawCode),
      userId: new Types.ObjectId(req.authUser!.id),
      ...(req.authUser?.tokenId && Types.ObjectId.isValid(req.authUser.tokenId)
        ? { tokenId: new Types.ObjectId(req.authUser.tokenId) }
        : {}),
      email: req.authUser!.email,
      expiresAt,
    });

    res.status(201).json({ code: rawCode, reused: false });
  }),
);

/**
 * 2. Next.js /api/handoff exchanges the single-use code for a web session JWT.
 */
router.post(
  '/handoff/exchange',
  optionalAuth,
  jsonParser,
  asyncHandler(async (req, res) => {
    const { code } = z.object({ code: z.string().min(16).max(128) }).parse(req.body);
    const doc = await HandoffCodeModel.findOneAndDelete({
      codeHash: hashApiToken(code),
    }).lean();

    if (!doc || doc.expiresAt.getTime() < Date.now()) {
      throw new HttpError(401, 'Invalid or expired handoff code');
    }

    if (
      req.authUser?.authMethod === 'jwt' &&
      req.authUser.id === doc.userId.toString()
    ) {
      res.status(200).json({ reused: true });
      return;
    }

    const jwtToken = signSessionJwt(
      doc.userId.toString(),
      doc.email,
      doc.tokenId?.toString(),
    );
    res.cookie(SESSION_COOKIE_NAME, jwtToken, getSessionCookieOptions(req));
    res.status(200).json({ jwtToken, reused: false });
  }),
);

router.post(
  '/extension-logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.authUser?.tokenId && Types.ObjectId.isValid(req.authUser.tokenId)) {
      await ApiTokenModel.deleteOne({
        _id: new Types.ObjectId(req.authUser.tokenId),
        userId: new Types.ObjectId(req.authUser.id),
      });
    }
    res.status(200).json({ ok: true });
  }),
);

router.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, {
    ...getSessionCookieOptions(req),
    maxAge: undefined,
  });
  res.status(200).json({ ok: true });
});

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await UserModel.findById(req.authUser!.id).lean();
    if (!user) {
      throw new HttpError(401, 'User account not found');
    }
    res.status(200).json({ user: toUserDTO(user) });
  }),
);

router.get(
  '/tokens',
  requireAuth,
  asyncHandler(async (req, res) => {
    const tokens = await ApiTokenModel.find({ userId: req.authUser!.id })
      .sort({ _id: -1 })
      .lean();
    res.status(200).json({ tokens: tokens.map(toTokenDTO) });
  }),
);

router.post(
  '/tokens',
  requireAuth,
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = CreateTokenSchema.parse(req.body);
    const { token, rawToken } = await issueApiTokenForUser(
      new Types.ObjectId(req.authUser!.id),
      input.label,
    );

    // rawToken is returned ONCE on creation and never stored in plaintext.
    res.status(201).json({
      token,
      rawToken,
    });
  }),
);

router.delete(
  '/tokens/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) {
      throw new HttpError(400, 'Invalid token ID');
    }
    const deleted = await ApiTokenModel.deleteOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(req.authUser!.id),
    });
    if (deleted.deletedCount === 0) {
      throw new HttpError(404, 'Token not found');
    }
    res.status(200).json({ deleted: true, id });
  }),
);

export const authRouter = router;
