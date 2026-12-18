import mongoose, { Schema, Types, type Model } from 'mongoose';

export interface ReportDocument {
  _id: Types.ObjectId;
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
  status: 'uploading' | 'ready' | 'failed';
  createdAt: Date;
  updatedAt: Date;
}

const ReportSchema = new Schema<ReportDocument>(
  {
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
    status: {
      type: String,
      enum: ['uploading', 'ready', 'failed'],
      default: 'uploading',
      index: true,
    },
  },
  { timestamps: true },
);

export const ReportModel: Model<ReportDocument> =
  (mongoose.models.Report as Model<ReportDocument>) ||
  mongoose.model<ReportDocument>('Report', ReportSchema);
