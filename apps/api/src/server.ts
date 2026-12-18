import dotenv from 'dotenv';
import { connectDB } from './config/db';
import { createApp } from './app';

dotenv.config();

const PORT = Number(process.env.PORT || 4000);
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/framepin';

async function bootstrap() {
  await connectDB(MONGO_URI);
  const app = createApp();

  app.listen(PORT, () => {
    console.log(`[framepin-api] listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('[framepin-api] startup failed:', err);
  process.exit(1);
});
