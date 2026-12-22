import mongoose, { Schema, Types, type Model } from 'mongoose';

export interface HandoffCodeDocument {
  _id: Types.ObjectId;
  codeHash: string;
  userId: Types.ObjectId;
  email: string;
  expiresAt: Date;
}

const HandoffCodeSchema = new Schema<HandoffCodeDocument>(
  {
    codeHash: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    email: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// MongoDB TTL index automatically purges unredeemed handoff codes once expired.
HandoffCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const HandoffCodeModel: Model<HandoffCodeDocument> =
  (mongoose.models.HandoffCode as Model<HandoffCodeDocument>) ||
  mongoose.model<HandoffCodeDocument>('HandoffCode', HandoffCodeSchema);
