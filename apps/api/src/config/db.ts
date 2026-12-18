import mongoose from 'mongoose';
import { GridFSBucket } from 'mongodb';

let bucket: GridFSBucket | null = null;
let connectPromise: Promise<typeof mongoose> | null = null;

/**
 * Singleton MongoDB connection + GridFSBucket initializer.
 * Reuses one connection pool across all Express request handlers.
 */
export async function connectDB(uri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!connectPromise) {
    connectPromise = mongoose.connect(uri, {
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 5000,
    });
  }

  const conn = await connectPromise;
  const db = conn.connection.db;
  if (!db) {
    throw new Error('MongoDB connection established without active Db instance');
  }

  if (!bucket) {
    bucket = new GridFSBucket(db, { bucketName: 'videos' });
  }

  return conn;
}

export function getVideoBucket(): GridFSBucket {
  if (!bucket) {
    throw new Error('GridFSBucket is not initialized. Call connectDB() first.');
  }
  return bucket;
}
