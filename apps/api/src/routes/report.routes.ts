import express, { Router, type Request } from 'express';
import { Types } from 'mongoose';
import {
  FinalizeReportSchema,
  InitReportSchema,
  isFailureEvent,
  scrubTimelineEvent,
  type ReportDTO,
  type ReportDetailResponse,
  type ReportListResponse,
  type TimelineEvent,
} from '@framepin/shared';
import { getVideoBucket } from '../config/db';
import { ReportModel, type ReportDocument } from '../models/Report';
import { TimelineEventModel } from '../models/TimelineEvent';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/errorHandler';
import { generateShareToken, timingSafeEqualStr } from '../utils/auth';

const router = Router();
const jsonParser = express.json({ limit: '10mb' });

function assertObjectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, 'Invalid report ID format');
  }
  return new Types.ObjectId(id);
}

function assertReportOwner(report: ReportDocument, req: Request): void {
  if (!req.authUser) {
    throw new HttpError(401, 'Authentication required');
  }
  if (!report.ownerId || report.ownerId.toString() !== req.authUser.id) {
    throw new HttpError(403, 'You do not have permission to modify this report');
  }
}

function assertReportReadAccess(
  report: ReportDocument,
  req: Request,
): { isOwner: boolean; shareQueryToken?: string } {
  const isOwner = Boolean(
    req.authUser && report.ownerId && report.ownerId.toString() === req.authUser.id,
  );
  if (isOwner) {
    return { isOwner: true };
  }

  const shareParam =
    typeof req.query.share === 'string' ? req.query.share.trim() : '';
  if (
    shareParam &&
    report.shareToken &&
    timingSafeEqualStr(shareParam, report.shareToken)
  ) {
    return { isOwner: false, shareQueryToken: shareParam };
  }

  if (!req.authUser) {
    throw new HttpError(401, 'Authentication required');
  }
  throw new HttpError(403, 'You do not have access to this report');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toReportDTO(
  report: ReportDocument,
  opts?: {
    fallbackCounts?: { eventCount: number; failureCount: number };
    includeShareToken?: boolean;
    shareQueryToken?: string;
  },
): ReportDTO {
  const id = report._id.toString();
  const tokenForVideo = opts?.includeShareToken
    ? report.shareToken
    : opts?.shareQueryToken;
  const videoUrl = tokenForVideo
    ? `/api/reports/${id}/video?share=${encodeURIComponent(tokenForVideo)}`
    : `/api/reports/${id}/video`;

  return {
    id,
    title: report.title,
    url: report.url,
    durationMs: report.durationMs,
    viewport: report.viewport,
    status: report.status,
    videoUrl,
    ...(opts?.includeShareToken && report.shareToken
      ? { shareToken: report.shareToken }
      : {}),
    videoSizeBytes: report.videoSizeBytes,
    eventCount: report.eventCount ?? opts?.fallbackCounts?.eventCount ?? 0,
    failureCount: report.failureCount ?? opts?.fallbackCounts?.failureCount ?? 0,
    createdAt: new Date(report.createdAt).toISOString(),
  };
}

/**
 * 0. List recent reports owned by the authenticated user using cursor pagination on _id.
 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const rawLimit = Number.parseInt(String(req.query.limit ?? '20'), 10);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(50, rawLimit))
      : 20;

    const filter: Record<string, unknown> = {
      ownerId: new Types.ObjectId(req.authUser!.id),
      status: 'ready',
    };

    if (typeof req.query.cursor === 'string' && req.query.cursor.trim()) {
      const cursorId = assertObjectId(req.query.cursor.trim());
      filter._id = { $lt: cursorId };
    }

    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const pattern = new RegExp(escapeRegex(req.query.q.trim().slice(0, 100)), 'i');
      filter.$or = [{ title: pattern }, { url: pattern }];
    }

    if (req.query.failuresOnly === 'true') {
      filter.failureCount = { $gt: 0 };
    }

    // Fetch limit + 1 docs so we know if another page exists without a countDocuments() scan.
    const docs = await ReportModel.find(filter)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = docs.length > limit;
    const pageDocs = hasMore ? docs.slice(0, limit) : docs;

    // Backfill event/failure counts in one batched aggregate only for legacy reports missing them.
    const missingCountIds = pageDocs
      .filter((d) => d.eventCount === undefined || d.failureCount === undefined)
      .map((d) => d._id);

    const fallbackMap = new Map<string, { eventCount: number; failureCount: number }>();
    if (missingCountIds.length > 0) {
      const agg = await TimelineEventModel.aggregate<{
        _id: Types.ObjectId;
        eventCount: number;
        failureCount: number;
      }>([
        { $match: { reportId: { $in: missingCountIds } } },
        {
          $group: {
            _id: '$reportId',
            eventCount: { $sum: 1 },
            failureCount: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      {
                        $and: [
                          { $eq: ['$type', 'console'] },
                          { $eq: ['$payload.level', 'error'] },
                        ],
                      },
                      {
                        $and: [
                          { $eq: ['$type', 'network'] },
                          {
                            $or: [
                              { $eq: ['$payload.ok', false] },
                              { $gte: ['$payload.status', 400] },
                              { $eq: ['$payload.status', 0] },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]);

      for (const row of agg) {
        fallbackMap.set(row._id.toString(), {
          eventCount: row.eventCount,
          failureCount: row.failureCount,
        });
      }
    }

    const reports = pageDocs.map((doc) =>
      toReportDTO(doc, {
        fallbackCounts: fallbackMap.get(doc._id.toString()),
        includeShareToken: true,
      }),
    );
    const nextCursor =
      hasMore && reports.length > 0 ? reports[reports.length - 1].id : null;

    const response: ReportListResponse = { reports, nextCursor };
    res.status(200).json(response);
  }),
);

/**
 * 1. Initialize a new bug report before uploading the video stream.
 */
router.post(
  '/init',
  requireAuth,
  jsonParser,
  asyncHandler(async (req, res) => {
    const input = InitReportSchema.parse(req.body);
    const report = await ReportModel.create({
      ...input,
      ownerId: new Types.ObjectId(req.authUser!.id),
      shareToken: generateShareToken(),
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
  requireAuth,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId);
    if (!report) {
      throw new HttpError(404, 'Report not found');
    }
    assertReportOwner(report, req);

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
  requireAuth,
  jsonParser,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId);
    if (!report) {
      throw new HttpError(404, 'Report not found');
    }
    assertReportOwner(report, req);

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

    const failureCount = normalized.filter((evt) => isFailureEvent(evt)).length;
    report.durationMs = durationMs;
    report.eventCount = normalized.length;
    report.failureCount = failureCount;
    report.status = 'ready';
    await report.save();

    res.status(200).json({
      reportId: report._id.toString(),
      viewerPath: report.shareToken
        ? `/watch/${report._id.toString()}?share=${report.shareToken}`
        : `/watch/${report._id.toString()}`,
      eventCount: normalized.length,
      failureCount,
    });
  }),
);

/**
 * 4. Fetch report metadata and chronologically sorted timeline events.
 */
router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);

    const [report, eventDocs] = await Promise.all([
      ReportModel.findById(reportId).lean(),
      TimelineEventModel.find({ reportId }).sort({ offsetMs: 1 }).lean(),
    ]);

    if (!report) {
      throw new HttpError(404, 'Report not found');
    }
    const { isOwner, shareQueryToken } = assertReportReadAccess(report, req);

    const events: TimelineEvent[] = eventDocs.map((doc) => ({
      id: doc.eventId,
      type: doc.type,
      offsetMs: doc.offsetMs,
      ...(doc.payload as Record<string, unknown>),
    })) as TimelineEvent[];

    const response: ReportDetailResponse = {
      report: toReportDTO(report, {
        fallbackCounts: {
          eventCount: events.length,
          failureCount: events.filter((e) => isFailureEvent(e)).length,
        },
        includeShareToken: isOwner,
        shareQueryToken,
      }),
      events,
    };

    res.status(200).json(response);
  }),
);

/**
 * 4b. Delete a report and cascade-clean its TimelineEvents and GridFS video chunks.
 */
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId).lean();
    if (!report) {
      throw new HttpError(404, 'Report not found');
    }
    assertReportOwner(report, req);

    await TimelineEventModel.deleteMany({ reportId });

    if (report.videoFileId) {
      const bucket = getVideoBucket();
      try {
        await bucket.delete(report.videoFileId);
      } catch (err) {
        // Ignore missing GridFS file so partial uploads can still be deleted cleanly.
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('FileNotFound')) {
          throw err;
        }
      }
    }

    await ReportModel.deleteOne({ _id: reportId });
    res.status(200).json({ deleted: true, id: reportId.toString() });
  }),
);

/**
 * 5. Stream video with HTTP 206 Partial Content so HTML5 <video> seeking works instantly.
 */
router.get(
  '/:id/video',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const reportId = assertObjectId(req.params.id);
    const report = await ReportModel.findById(reportId).lean();
    if (!report || !report.videoFileId) {
      throw new HttpError(404, 'Video not found for report');
    }
    assertReportReadAccess(report, req);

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
