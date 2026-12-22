import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { authRouter } from './routes/auth.routes';
import { reportRouter } from './routes/report.routes';
import { errorHandler } from './middleware/errorHandler';

function getAllowedOrigins(): Set<string> {
  const raw = process.env.CORS_ORIGIN || 'http://localhost:3000';
  const list = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  list.push('http://localhost:3000');
  return new Set(list);
}

export function createApp() {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  // Required behind Render/Vercel reverse proxies so req.secure & x-forwarded-proto work.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow the Next.js viewer on a separate origin to stream <video>.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, '');
        if (
          allowedOrigins.has(normalized) ||
          normalized.startsWith('chrome-extension://')
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
    }),
  );

  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'framepin-api' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/reports', reportRouter);
  app.use(errorHandler);

  return app;
}
