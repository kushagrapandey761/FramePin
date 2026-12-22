import mongoose, { Schema, Types, type Model } from 'mongoose';

export interface ReportDocument {
  _id: Types.ObjectId;
  ownerId?: Types.ObjectId;
  shareToken?: string;
  title: string;
  url: string;
  durationMs: number;
  viewport: {
    width: number;
    height: number;
  };
  videoFileId?: Types.ObjectId;
  videoSizeBytes?: number;
  videoMimeType: string;
  eventCount?: number;
  failureCount?: number;
  status: 'uploading' | 'ready' | 'failed';
  createdAt: Date;
  updatedAt: Date;
}

const ReportSchema = new Schema<ReportDocument>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: false, index: true },
    shareToken: { type: String, required: false },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    url: { type: String, required: true, maxlength: 2048 },
    durationMs: { type: Number, required: true, min: 0 },
    viewport: {
      width: { type: Number, required: true, min: 1 },
      height: { type: Number, required: true, min: 1 },
    },
    videoFileId: { type: Schema.Types.ObjectId, required: false },
    videoSizeBytes: { type: Number, required: false },
    videoMimeType: { type: String, default: 'video/webm' },
    eventCount: { type: Number, required: false, min: 0 },
    failureCount: { type: Number, required: false, min: 0 },
    status: {
      type: String,
      enum: ['uploading', 'ready', 'failed'],
      default: 'uploading',
      index: true,
    },
  },
  { timestamps: true },
);

// Supports per-user newest-first cursor pagination on the Reports Dashboard.
ReportSchema.index({ ownerId: 1, status: 1, _id: -1 });
ReportSchema.index({ status: 1, _id: -1 });

export const ReportModel: Model<ReportDocument> =
  (mongoose.models.Report as Model<ReportDocument>) ||
  mongoose.model<ReportDocument>('Report', ReportSchema);
