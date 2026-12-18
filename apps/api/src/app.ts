import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { reportRouter } from './routes/report.routes';
import { errorHandler } from './middleware/errorHandler';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      // Allow the Next.js viewer on a separate localhost port to stream <video>.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
    }),
  );

  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'framepin-api' });
  });

  app.use('/api/reports', reportRouter);
  app.use(errorHandler);

  return app;
}
