import express, { Router } from 'express';
import { Types } from 'mongoose';
import {
  LoginSchema,
  RegisterSchema,
  type UserDTO,
} from '@framepin/shared';
import { ApiTokenModel } from '../models/ApiToken';
import { UserModel, type UserDocument } from '../models/User';
import { asyncHandler, HttpError } from '../middleware/errorHandler';
import { requireAuth } from '../middleware/auth';
import {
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

export const authRouter = router;
