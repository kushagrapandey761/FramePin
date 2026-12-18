import mongoose, { Schema, Types, type Model } from 'mongoose';
import type { TimelineEvent } from '@framepin/shared';

export interface TimelineEventDocument {
  _id: Types.ObjectId;
  reportId: Types.ObjectId;
  eventId: string;
  type: TimelineEvent['type'];
  offsetMs: number;
  payload: Omit<TimelineEvent, 'id' | 'type' | 'offsetMs'>;
}

const TimelineEventSchema = new Schema<TimelineEventDocument>(
  {
    reportId: {
      type: Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
    },
    eventId: { type: String, required: true },
    type: {
      type: String,
      enum: ['network', 'console', 'click'],
      required: true,
    },
    offsetMs: { type: Number, required: true, min: 0 },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { versionKey: false },
);

// Compound index keeps timeline queries sorted by offsetMs without an in-memory SORT stage.
TimelineEventSchema.index({ reportId: 1, offsetMs: 1 });

export const TimelineEventModel: Model<TimelineEventDocument> =
  (mongoose.models.TimelineEvent as Model<TimelineEventDocument>) ||
  mongoose.model<TimelineEventDocument>('TimelineEvent', TimelineEventSchema);
