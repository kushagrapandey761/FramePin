import { z } from 'zod';

export const ViewportSchema = z.object({
  width: z.number().int().positive().max(10000),
  height: z.number().int().positive().max(10000),
});

export const NetworkEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('network'),
  offsetMs: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  method: z.string().min(1).max(16),
  url: z.string().min(1).max(4096),
  status: z.number().int().min(0).max(599),
  ok: z.boolean(),
  reqHeaders: z.record(z.string()).optional(),
  resHeaders: z.record(z.string()).optional(),
  reqBodySnippet: z.string().max(4096).optional(),
  resBodySnippet: z.string().max(4096).optional(),
  errorMessage: z.string().max(1024).optional(),
});

export const ConsoleEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('console'),
  offsetMs: z.number().int().min(0),
  level: z.enum(['error', 'warn']),
  message: z.string().max(4096),
  stack: z.string().max(8192).optional(),
});

export const ClickEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('click'),
  offsetMs: z.number().int().min(0),
  selector: z.string().min(1).max(512),
  tagName: z.string().max(32),
  text: z.string().max(256).optional(),
  x: z.number().min(0),
  y: z.number().min(0),
});

export const TimelineEventSchema = z.discriminatedUnion('type', [
  NetworkEventSchema,
  ConsoleEventSchema,
  ClickEventSchema,
]);

export const InitReportSchema = z.object({
  title: z.string().trim().min(1).max(200),
  url: z.string().url().max(2048),
  durationMs: z.number().int().min(0),
  viewport: ViewportSchema,
});

export const FinalizeReportSchema = z.object({
  durationMs: z.number().int().min(0),
  events: z.array(TimelineEventSchema).max(25000),
});

export const RegisterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(160).toLowerCase(),
  password: z.string().min(8).max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(160).toLowerCase(),
  password: z.string().min(1).max(128),
});

export const CreateTokenSchema = z.object({
  label: z.string().trim().min(1).max(60),
});

export type Viewport = z.infer<typeof ViewportSchema>;
export type NetworkEvent = z.infer<typeof NetworkEventSchema>;
export type ConsoleEvent = z.infer<typeof ConsoleEventSchema>;
export type ClickEvent = z.infer<typeof ClickEventSchema>;
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;
export type InitReportInput = z.infer<typeof InitReportSchema>;
export type FinalizeReportInput = z.infer<typeof FinalizeReportSchema>;
export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type CreateTokenInput = z.infer<typeof CreateTokenSchema>;

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface ApiTokenDTO {
  id: string;
  label: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ReportDTO {
  id: string;
  title: string;
  url: string;
  durationMs: number;
  viewport: Viewport;
  status: 'uploading' | 'ready' | 'failed';
  videoUrl: string;
  shareToken?: string;
  videoSizeBytes?: number;
  eventCount?: number;
  failureCount?: number;
  createdAt: string;
}

export interface ReportDetailResponse {
  report: ReportDTO;
  events: TimelineEvent[];
}

export interface ReportListResponse {
  reports: ReportDTO[];
  nextCursor: string | null;
}
