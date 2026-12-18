import express, { Router } from 'express';
import { Types } from 'mongoose';
import {
  FinalizeReportSchema,
  InitReportSchema,
  scrubTimelineEvent,
  type ReportDetailResponse,
  type TimelineEvent,
} from '@framepin/shared';
import { getVideoBucket } from '../config/db';
import { ReportModel } from '../models/Report';
import { TimelineEventModel } from '../models/TimelineEvent';
import { asyncHandler, HttpError } from '../middleware/errorHandler';

const router = Router();
const jsonParser = express.json({ limit: '10mb' });

function assertObjectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, 'Invalid report ID format');
  }
  return new Types.ObjectId(id);
}

/**
 * 1. Initialize a new bug report before uploading the video stream.
 */
router.post(
  '/init',
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = InitReportSchema.parse(req.body);
    const report = await ReportModel.create({
      ...input,
      status: 'uploading',
    });

    const id = report._id.toString();
    res.status(201).json({
      reportId: id,
      uploadVideoUrl: `/api/reports/${id}/video`,
      finalizeUrl: `/api/reports/${id}/finalize`,
    });
  }),
);

/**
 * 2. Stream raw video bytes directly into MongoDB GridFS (no heap buffering).
 * Deliberately mounted WITHOUT express.json() so raw binary flows straight to GridFS.
 */
router.put(
  '/:id/video',
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId);
    if (!report) {
      throw new HttpError(404, 'Report not found');
    }

    const contentType = req.header('content-type') || 'video/webm';
    const bucket = getVideoBucket();
    const uploadStream = bucket.openUploadStream(`${reportId.toString()}.webm`, {
      contentType,
      metadata: { reportId: reportId.toString() },
    });

    let uploadedBytes = 0;
    req.on('data', (chunk: Buffer) => {
      uploadedBytes += chunk.length;
    });

    await new Promise<void>((resolve, reject) => {
      const onAborted = () => {
        uploadStream.abort().catch(() => undefined);
        reject(new HttpError(499, 'Client aborted video upload'));
      };

      req.once('aborted', onAborted);
      uploadStream.once('error', (err) => {
        req.off('aborted', onAborted);
        reject(err);
      });
      uploadStream.once('finish', () => {
        req.off('aborted', onAborted);
        resolve();
      });

      req.pipe(uploadStream);
    });

    if (uploadedBytes === 0) {
      throw new HttpError(400, 'Empty video stream');
    }

    report.videoFileId = uploadStream.id as Types.ObjectId;
    report.videoSizeBytes = uploadedBytes;
    report.videoMimeType = contentType;
    await report.save();

    res.status(200).json({
      reportId: report._id.toString(),
      videoSizeBytes: uploadedBytes,
    });
  }),
);

/**
 * 3. Persist scrubbed TimelineEvents in a single batch and mark the report ready.
 */
router.post(
  '/:id/finalize',
  jsonParser,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId);
    if (!report) {
      throw new HttpError(404, 'Report not found');
    }

    const { durationMs, events } = FinalizeReportSchema.parse(req.body);

    // Defense-in-depth: re-run scrubbing server-side and sort ascending by offsetMs.
    const normalized = events
      .map((evt) => scrubTimelineEvent(evt))
      .sort((a, b) => a.offsetMs - b.offsetMs);

    await TimelineEventModel.deleteMany({ reportId });

    if (normalized.length > 0) {
      const docs = normalized.map((evt) => {
        const { id, type, offsetMs, ...payload } = evt;
        return {
          reportId,
          eventId: id,
          type,
          offsetMs,
          payload,
        };
      });
      await TimelineEventModel.insertMany(docs, { ordered: false });
    }

    report.durationMs = durationMs;
    report.status = 'ready';
    await report.save();

    res.status(200).json({
      reportId: report._id.toString(),
      viewerPath: `/watch/${report._id.toString()}`,
      eventCount: normalized.length,
    });
  }),
);

/**
 * 4. Fetch report metadata and chronologically sorted timeline events.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);

    const [report, eventDocs] = await Promise.all([
      ReportModel.findById(reportId).lean(),
      TimelineEventModel.find({ reportId }).sort({ offsetMs: 1 }).lean(),
    ]);

    if (!report) {
      throw new HttpError(404, 'Report not found');
    }

    const events: TimelineEvent[] = eventDocs.map((doc) => ({
      id: doc.eventId,
      type: doc.type,
      offsetMs: doc.offsetMs,
      ...(doc.payload as Record<string, unknown>),
    })) as TimelineEvent[];

    const response: ReportDetailResponse = {
      report: {
        id: report._id.toString(),
        title: report.title,
        url: report.url,
        durationMs: report.durationMs,
        viewport: report.viewport,
        status: report.status,
        videoUrl: `/api/reports/${report._id.toString()}/video`,
        createdAt: new Date(report.createdAt).toISOString(),
      },
      events,
    };

    res.status(200).json(response);
  }),
);

/**
 * 5. Stream video with HTTP 206 Partial Content so HTML5 <video> seeking works instantly.
 */
router.get(
  '/:id/video',
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId).lean();
    if (!report || !report.videoFileId) {
      throw new HttpError(404, 'Video not found for report');
    }

    const bucket = getVideoBucket();
    const fileDoc = await bucket.find({ _id: report.videoFileId }).next();
    if (!fileDoc) {
      throw new HttpError(404, 'Video file missing from storage');
    }

    const totalSize = fileDoc.length;
    const contentType = report.videoMimeType || 'video/webm';
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);

    if (!rangeHeader) {
      res.status(200);
      res.setHeader('Content-Length', totalSize);
      bucket.openDownloadStream(report.videoFileId).pipe(res);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const requestedEnd = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
    const end = Math.min(requestedEnd, totalSize - 1);

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', chunkSize);

    // Note: GridFS openDownloadStream `end` is EXCLUSIVE, so pass `end + 1`.
    const downloadStream = bucket.openDownloadStream(report.videoFileId, {
      start,
      end: end + 1,
    });
    downloadStream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to stream video' });
      } else {
        res.destroy(err);
      }
    });
    downloadStream.pipe(res);
  }),
);

export const reportRouter = router;
