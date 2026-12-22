import mongoose, { Schema, Types, type Model } from 'mongoose';

export interface ApiTokenDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  label: string;
  prefix: string;
  tokenHash: string;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ApiTokenSchema = new Schema<ApiTokenDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    prefix: { type: String, required: true, maxlength: 24 },
    tokenHash: { type: String, required: true, unique: true },
    lastUsedAt: { type: Date, required: false },
  },
  { timestamps: true },
);

export const ApiTokenModel: Model<ApiTokenDocument> =
  (mongoose.models.ApiToken as Model<ApiTokenDocument>) ||
  mongoose.model<ApiTokenDocument>('ApiToken', ApiTokenSchema);
