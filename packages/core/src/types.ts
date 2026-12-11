import { z } from 'zod';

/**
 * Browser-safe canonical domain types, discriminated unions, and REST API DTOs.
 * Imported directly by @ars/server, @ars/overlay, @ars/web, and @ars/cli via `@ars/core/types`.
 * MUST NOT import Node built-ins or better-sqlite3.
 */

export const SCHEMA_VERSION = 2 as const;
export const MAX_ATTACHMENTS_PER_REMARK = 6 as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

// ---------------------------------------------------------------------------
// Core Enum Schemas
// ---------------------------------------------------------------------------

export const TargetKindSchema = z.enum(['web', 'image', 'video', 'audio']);
export type TargetKind = z.infer<typeof TargetKindSchema>;

export const RemarkStatusSchema = z.enum([
  'open',
  'in_progress',
  'resolved',
  'dismissed',
]);
export type RemarkStatus = z.infer<typeof RemarkStatusSchema>;

export const RemarkCategorySchema = z.enum([
  'layout',
  'visual',
  'copy',
  'motion',
  'interaction',
  'bug',
  'other',
]);
export type RemarkCategory = z.infer<typeof RemarkCategorySchema>;

export const RemarkSeveritySchema = z.enum(['blocker', 'normal', 'nit']);
export type RemarkSeverity = z.infer<typeof RemarkSeveritySchema>;

export const AnchorTypeSchema = z.enum([
  'element',
  'region',
  'point',
  'page',
  'transcript',
]);
export type AnchorType = z.infer<typeof AnchorTypeSchema>;

export const VideoMarkerKindSchema = z.enum([
  'quote',
  'question',
  'highlight',
  'issue',
  'chapter',
  'other',
]);
export type VideoMarkerKind = z.infer<typeof VideoMarkerKindSchema>;

export const VideoMarkerCreatorSchema = z.enum(['agent', 'user']);
export type VideoMarkerCreator = z.infer<typeof VideoMarkerCreatorSchema>;

export const AttachmentKindSchema = z.enum(['reference', 'snapshot']);
export type AttachmentKind = z.infer<typeof AttachmentKindSchema>;

export const ExportFormatSchema = z.enum(['md', 'json']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const RemarkStatusFilterSchema = z.union([
  RemarkStatusSchema,
  z.literal('all'),
]);
export type RemarkStatusFilter = z.infer<typeof RemarkStatusFilterSchema>;

// ---------------------------------------------------------------------------
// Status State Machine
// ---------------------------------------------------------------------------

export const ALLOWED_STATUS_TRANSITIONS: Record<
  RemarkStatus,
  readonly RemarkStatus[]
> = {
  open: ['in_progress', 'resolved', 'dismissed'],
  in_progress: ['open', 'resolved', 'dismissed'],
  resolved: ['open', 'in_progress', 'dismissed'],
  dismissed: ['open', 'in_progress', 'resolved'],
};

export function canTransitionRemarkStatus(
  from: RemarkStatus,
  to: RemarkStatus,
): boolean {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------
// Strict Discriminated Union for Anchor JSON
// ---------------------------------------------------------------------------

export const RectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
});
export type Rect = z.infer<typeof RectSchema>;

export const ViewportSchema = z.object({
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  devicePixelRatio: z.number().finite().positive().optional(),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const ScrollSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Scroll = z.infer<typeof ScrollSchema>;

export const WebElementAnchorSchema = z.object({
  kind: z.literal('web-element'),
  selector: z.string().min(1),
  fallbackSelectors: z.array(z.string().min(1)).optional(),
  tagName: z.string().min(1).optional(),
  sectionTitle: z.string().optional(),
  textExcerpt: z.string().optional(),
  rect: RectSchema,
  viewport: ViewportSchema,
  scroll: ScrollSchema,
});
export type WebElementAnchor = z.infer<typeof WebElementAnchorSchema>;

export const WebRegionAnchorSchema = z.object({
  kind: z.literal('web-region'),
  selector: z.string().min(1).optional(),
  sectionTitle: z.string().optional(),
  textExcerpt: z.string().optional(),
  rect: RectSchema,
  viewport: ViewportSchema,
  scroll: ScrollSchema,
});
export type WebRegionAnchor = z.infer<typeof WebRegionAnchorSchema>;

export const WebPageAnchorSchema = z.object({
  kind: z.literal('web-page'),
  title: z.string().optional(),
  viewport: ViewportSchema.optional(),
  scroll: ScrollSchema.optional(),
});
export type WebPageAnchor = z.infer<typeof WebPageAnchorSchema>;

export const ImagePointAnchorSchema = z.object({
  kind: z.literal('image-point'),
  xPct: z.number().finite().min(0).max(100),
  yPct: z.number().finite().min(0).max(100),
  naturalWidth: z.number().int().positive(),
  naturalHeight: z.number().int().positive(),
});
export type ImagePointAnchor = z.infer<typeof ImagePointAnchorSchema>;

export const ImageRegionAnchorSchema = z.object({
  kind: z.literal('image-region'),
  xPct: z.number().finite().min(0).max(100),
  yPct: z.number().finite().min(0).max(100),
  wPct: z.number().finite().min(0).max(100),
  hPct: z.number().finite().min(0).max(100),
  naturalWidth: z.number().int().positive(),
  naturalHeight: z.number().int().positive(),
});
export type ImageRegionAnchor = z.infer<typeof ImageRegionAnchorSchema>;

export const ImagePageAnchorSchema = z.object({
  kind: z.literal('image-page'),
  naturalWidth: z.number().int().positive(),
  naturalHeight: z.number().int().positive(),
});
export type ImagePageAnchor = z.infer<typeof ImagePageAnchorSchema>;

export const VideoPointAnchorSchema = z.object({
  kind: z.literal('video-point'),
  timeMs: z.number().finite().min(0),
  frame: z.number().int().min(0).optional(),
  xPct: z.number().finite().min(0).max(100),
  yPct: z.number().finite().min(0).max(100),
  videoWidth: z.number().int().positive(),
  videoHeight: z.number().int().positive(),
  segmentId: z.string().min(1).optional(),
  subtitleExcerpt: z.string().optional(),
});
export type VideoPointAnchor = z.infer<typeof VideoPointAnchorSchema>;

export const VideoRegionAnchorSchema = z.object({
  kind: z.literal('video-region'),
  timeMs: z.number().finite().min(0),
  frame: z.number().int().min(0).optional(),
  xPct: z.number().finite().min(0).max(100),
  yPct: z.number().finite().min(0).max(100),
  wPct: z.number().finite().min(0).max(100),
  hPct: z.number().finite().min(0).max(100),
  videoWidth: z.number().int().positive(),
  videoHeight: z.number().int().positive(),
  segmentId: z.string().min(1).optional(),
  subtitleExcerpt: z.string().optional(),
});
export type VideoRegionAnchor = z.infer<typeof VideoRegionAnchorSchema>;

export const VideoTranscriptAnchorSchema = z.object({
  kind: z.literal('video-transcript'),
  segmentId: z.string().min(1),
  startMs: z.number().finite().min(0),
  endMs: z.number().finite().min(0),
  originalText: z.string(),
  editedText: z.string().optional(),
  selectedText: z.string().optional(),
});
export type VideoTranscriptAnchor = z.infer<typeof VideoTranscriptAnchorSchema>;

export const AudioPointAnchorSchema = z.object({
  kind: z.literal('audio-point'),
  timeMs: z.number().finite().min(0),
  segmentId: z.string().min(1).optional(),
  subtitleExcerpt: z.string().optional(),
});
export type AudioPointAnchor = z.infer<typeof AudioPointAnchorSchema>;

const AudioRegionAnchorBaseSchema = z.object({
  kind: z.literal('audio-region'),
  startMs: z.number().finite().min(0),
  endMs: z.number().finite().min(0),
  segmentId: z.string().min(1).optional(),
  subtitleExcerpt: z.string().optional(),
});
export const AudioRegionAnchorSchema = AudioRegionAnchorBaseSchema.refine(
  (a) => a.endMs >= a.startMs,
  {
    message: 'endMs must be greater than or equal to startMs',
    path: ['endMs'],
  },
);
export type AudioRegionAnchor = z.infer<typeof AudioRegionAnchorSchema>;

export const AudioTranscriptAnchorSchema = z.object({
  kind: z.literal('audio-transcript'),
  segmentId: z.string().min(1),
  startMs: z.number().finite().min(0),
  endMs: z.number().finite().min(0),
  originalText: z.string(),
  editedText: z.string().optional(),
  selectedText: z.string().optional(),
});
export type AudioTranscriptAnchor = z.infer<typeof AudioTranscriptAnchorSchema>;

const AnchorBaseSchema = z.discriminatedUnion('kind', [
  WebElementAnchorSchema,
  WebRegionAnchorSchema,
  WebPageAnchorSchema,
  ImagePointAnchorSchema,
  ImageRegionAnchorSchema,
  ImagePageAnchorSchema,
  VideoPointAnchorSchema,
  VideoRegionAnchorSchema,
  VideoTranscriptAnchorSchema,
  AudioPointAnchorSchema,
  AudioRegionAnchorBaseSchema,
  AudioTranscriptAnchorSchema,
]);
export const AnchorSchema = AnchorBaseSchema.superRefine((anchor, ctx) => {
  if (anchor.kind === 'audio-region' && anchor.endMs < anchor.startMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'endMs must be greater than or equal to startMs',
      path: ['endMs'],
    });
  }
});
export type Anchor = z.infer<typeof AnchorSchema>;
export type AnchorKind = Anchor['kind'];

const ANCHOR_KIND_TO_TYPE: Record<AnchorKind, AnchorType> = {
  'web-element': 'element',
  'web-region': 'region',
  'web-page': 'page',
  'image-point': 'point',
  'image-region': 'region',
  'image-page': 'page',
  'video-point': 'point',
  'video-region': 'region',
  'video-transcript': 'transcript',
  'audio-point': 'point',
  'audio-region': 'region',
  'audio-transcript': 'transcript',
};

export function deriveAnchorType(anchor: Anchor): AnchorType {
  return ANCHOR_KIND_TO_TYPE[anchor.kind];
}

// ---------------------------------------------------------------------------
// Target Metadata Discriminated Union
// ---------------------------------------------------------------------------

export const WebTargetMetaSchema = z.object({
  kind: z.literal('web'),
  baseUrl: z.string().url().optional(),
});
export type WebTargetMeta = z.infer<typeof WebTargetMetaSchema>;

export const ImageTargetMetaSchema = z.object({
  kind: z.literal('image'),
  originalPath: z.string().min(1).optional(),
  absPath: z.string().min(1).optional(),
  storedFilename: z.string().min(1).optional(),
  mimeType: z.string().min(1).optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type ImageTargetMeta = z.infer<typeof ImageTargetMetaSchema>;

export const VideoTargetMetaSchema = z.object({
  kind: z.literal('video'),
  originalPath: z.string().min(1).optional(),
  absPath: z.string().min(1),
  mimeType: z.string().min(1).optional(),
  durationMs: z.number().finite().nonnegative().nullable().optional(),
  fps: z.number().finite().positive().nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  sourceManifestPath: z.string().min(1).optional(),
});
export type VideoTargetMeta = z.infer<typeof VideoTargetMetaSchema>;

export const AudioTargetMetaSchema = z.object({
  kind: z.literal('audio'),
  originalPath: z.string().min(1).optional(),
  absPath: z.string().min(1),
  mimeType: z.string().min(1).optional(),
  durationMs: z.number().finite().nonnegative().nullable().optional(),
  sampleRate: z.number().int().positive().nullable().optional(),
  channels: z.number().int().positive().nullable().optional(),
  bitrate: z.number().finite().positive().nullable().optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  sourceManifestPath: z.string().min(1).optional(),
});
export type AudioTargetMeta = z.infer<typeof AudioTargetMetaSchema>;

export const TargetMetaSchema = z.discriminatedUnion('kind', [
  WebTargetMetaSchema,
  ImageTargetMetaSchema,
  VideoTargetMetaSchema,
  AudioTargetMetaSchema,
]);
export type TargetMeta = z.infer<typeof TargetMetaSchema>;

// ---------------------------------------------------------------------------
// Canonical Domain Entities
// ---------------------------------------------------------------------------

export const MetaRecordSchema = z.object({
  workspacePath: z.string().min(1),
  targetUrl: z.string().nullable(),
  schemaVersion: z.number().int().positive(),
  createdAt: z.string().min(1),
});
export type MetaRecord = z.infer<typeof MetaRecordSchema>;

export const TargetRecordSchema = z.object({
  id: z.string().min(1),
  kind: TargetKindSchema,
  title: z.string().min(1),
  ref: z.string().min(1),
  meta: TargetMetaSchema.nullable(),
  createdAt: z.string().min(1),
});
export type TargetRecord = z.infer<typeof TargetRecordSchema>;

export const AttachmentRecordSchema = z.object({
  id: z.string().min(1),
  remarkId: z.string().min(1),
  kind: AttachmentKindSchema,
  filename: z.string().min(1),
  absPath: z.string().min(1),
  mimeType: z.string().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  createdAt: z.string().min(1),
});
export type AttachmentRecord = z.infer<typeof AttachmentRecordSchema>;

export const RemarkRecordSchema = z.object({
  id: z.string().min(1),
  seqNo: z.number().int().positive(),
  targetId: z.string().min(1),
  status: RemarkStatusSchema,
  category: RemarkCategorySchema,
  severity: RemarkSeveritySchema,
  routeOrRef: z.string().min(1),
  anchorType: AnchorTypeSchema,
  anchor: AnchorSchema,
  content: z.string(),
  agentReply: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  resolvedAt: z.string().nullable(),
});
export type RemarkRecord = z.infer<typeof RemarkRecordSchema>;

export const RemarkWithRelationsSchema = RemarkRecordSchema.extend({
  target: TargetRecordSchema.nullable(),
  attachments: z.array(AttachmentRecordSchema),
});
export type RemarkWithRelations = z.infer<typeof RemarkWithRelationsSchema>;

export const RemarkStatusCountsSchema = z.object({
  open: z.number().int().nonnegative(),
  in_progress: z.number().int().nonnegative(),
  resolved: z.number().int().nonnegative(),
  dismissed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type RemarkStatusCounts = z.infer<typeof RemarkStatusCountsSchema>;

// ---------------------------------------------------------------------------
// REST API Request & Response DTOs (Shared across server / overlay / web)
// ---------------------------------------------------------------------------

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  workspacePath: z.string().min(1),
  targetUrl: z.string().nullable(),
  serverPort: z.number().int().positive().optional(),
  proxyPort: z.number().int().positive().optional(),
  schemaVersion: z.number().int().positive(),
  counts: RemarkStatusCountsSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const UpdateWorkspaceConfigRequestSchema = z.object({
  targetUrl: z.string().url().nullable(),
});
export type UpdateWorkspaceConfigRequest = z.infer<
  typeof UpdateWorkspaceConfigRequestSchema
>;

export const CreateTargetRequestSchema = z.object({
  kind: TargetKindSchema,
  title: z.string().trim().min(1),
  ref: z.string().trim().min(1),
  meta: TargetMetaSchema.nullable().optional(),
});
export type CreateTargetRequest = z.infer<typeof CreateTargetRequestSchema>;

export const UpdateTargetRequestSchema = z.object({
  title: z.string().trim().min(1).optional(),
  ref: z.string().trim().min(1).optional(),
  meta: TargetMetaSchema.nullable().optional(),
});
export type UpdateTargetRequest = z.infer<typeof UpdateTargetRequestSchema>;

export const TargetResponseSchema = z.object({
  target: TargetRecordSchema,
});
export type TargetResponse = z.infer<typeof TargetResponseSchema>;

export const TargetListResponseSchema = z.object({
  targets: z.array(TargetRecordSchema),
});
export type TargetListResponse = z.infer<typeof TargetListResponseSchema>;

export const CreateRemarkRequestSchema = z.object({
  targetId: z.string().min(1).optional(),
  category: RemarkCategorySchema.default('other'),
  severity: RemarkSeveritySchema.default('normal'),
  routeOrRef: z.string().trim().min(1),
  anchor: AnchorSchema,
  content: z.string().default(''),
});
export type CreateRemarkRequest = z.infer<typeof CreateRemarkRequestSchema>;

export const UpdateRemarkRequestSchema = z.object({
  status: RemarkStatusSchema.optional(),
  category: RemarkCategorySchema.optional(),
  severity: RemarkSeveritySchema.optional(),
  routeOrRef: z.string().trim().min(1).optional(),
  anchor: AnchorSchema.optional(),
  content: z.string().optional(),
  agentReply: z.string().nullable().optional(),
});
export type UpdateRemarkRequest = z.infer<typeof UpdateRemarkRequestSchema>;

export const ListRemarksQuerySchema = z.object({
  status: RemarkStatusFilterSchema.optional(),
  targetId: z.string().min(1).optional(),
  routeOrRef: z.string().min(1).optional(),
  ids: z.array(z.number().int().positive()).optional(),
  limit: z.number().int().positive().max(1000).optional(),
});
export type ListRemarksQuery = z.infer<typeof ListRemarksQuerySchema>;

export const RemarkResponseSchema = z.object({
  remark: RemarkWithRelationsSchema,
});
export type RemarkResponse = z.infer<typeof RemarkResponseSchema>;

export const RemarkListResponseSchema = z.object({
  remarks: z.array(RemarkWithRelationsSchema),
  counts: RemarkStatusCountsSchema,
});
export type RemarkListResponse = z.infer<typeof RemarkListResponseSchema>;

export const ResolveRemarksRequestSchema = z.object({
  seqNos: z.array(z.number().int().positive()).min(1),
  note: z.string().trim().min(1),
});
export type ResolveRemarksRequest = z.infer<typeof ResolveRemarksRequestSchema>;

export const ResolveRemarksResponseSchema = z.object({
  remarks: z.array(RemarkWithRelationsSchema),
});
export type ResolveRemarksResponse = z.infer<
  typeof ResolveRemarksResponseSchema
>;

export const AttachmentResponseSchema = z.object({
  attachment: AttachmentRecordSchema,
});
export type AttachmentResponse = z.infer<typeof AttachmentResponseSchema>;

// ---------------------------------------------------------------------------
// Video Annotation Entities & DTOs
// ---------------------------------------------------------------------------

export const VideoSegmentInputSchema = z.object({
  id: z.string().min(1).optional(),
  seqNo: z.number().int().positive().optional(),
  startMs: z.number().finite().nonnegative(),
  endMs: z.number().finite().nonnegative(),
  startFrame: z.number().int().nonnegative().nullable().optional(),
  endFrame: z.number().int().nonnegative().nullable().optional(),
  speaker: z.string().nullable().optional(),
  originalText: z.string(),
  editedText: z.string().nullable().optional(),
  approved: z.boolean().optional(),
});
export type VideoSegmentInput = z.infer<typeof VideoSegmentInputSchema>;

export const VideoSegmentRecordSchema = z.object({
  id: z.string().min(1),
  targetId: z.string().min(1),
  seqNo: z.number().int().positive(),
  startMs: z.number().finite().nonnegative(),
  endMs: z.number().finite().nonnegative(),
  startFrame: z.number().int().nonnegative().nullable(),
  endFrame: z.number().int().nonnegative().nullable(),
  speaker: z.string().nullable(),
  originalText: z.string(),
  editedText: z.string().nullable(),
  approved: z.boolean(),
  updatedAt: z.string().min(1),
});
export type VideoSegmentRecord = z.infer<typeof VideoSegmentRecordSchema>;

export const VideoMarkerInputSchema = z.object({
  id: z.string().min(1).optional(),
  kind: VideoMarkerKindSchema.optional(),
  label: z.string().trim().min(1),
  summary: z.string().nullable().optional(),
  timeMs: z.number().finite().nonnegative(),
  frame: z.number().int().nonnegative().nullable().optional(),
  xPct: z.number().finite().min(0).max(100).nullable().optional(),
  yPct: z.number().finite().min(0).max(100).nullable().optional(),
  createdBy: VideoMarkerCreatorSchema.optional(),
});
export type VideoMarkerInput = z.infer<typeof VideoMarkerInputSchema>;

export const VideoMarkerRecordSchema = z.object({
  id: z.string().min(1),
  targetId: z.string().min(1),
  kind: VideoMarkerKindSchema,
  label: z.string().min(1),
  summary: z.string().nullable(),
  timeMs: z.number().finite().nonnegative(),
  frame: z.number().int().nonnegative().nullable(),
  xPct: z.number().finite().min(0).max(100).nullable(),
  yPct: z.number().finite().min(0).max(100).nullable(),
  createdBy: VideoMarkerCreatorSchema,
  createdAt: z.string().min(1),
});
export type VideoMarkerRecord = z.infer<typeof VideoMarkerRecordSchema>;

export const VideoSegmentStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  approved: z.number().int().nonnegative(),
  edited: z.number().int().nonnegative(),
  unapprovedEdited: z.number().int().nonnegative(),
});
export type VideoSegmentStats = z.infer<typeof VideoSegmentStatsSchema>;

export const VideoDataResponseSchema = z.object({
  target: TargetRecordSchema,
  segments: z.array(VideoSegmentRecordSchema),
  markers: z.array(VideoMarkerRecordSchema),
  stats: VideoSegmentStatsSchema,
});
export type VideoDataResponse = z.infer<typeof VideoDataResponseSchema>;

export const UpsertVideoTargetRequestSchema = z.object({
  title: z.string().trim().min(1),
  ref: z.string().trim().min(1),
  meta: VideoTargetMetaSchema,
  segments: z.array(VideoSegmentInputSchema).optional(),
  markers: z.array(VideoMarkerInputSchema).optional(),
});
export type UpsertVideoTargetRequest = z.infer<
  typeof UpsertVideoTargetRequestSchema
>;

export const VideoImportManifestItemSchema = z.object({
  path: z.string().trim().min(1),
  title: z.string().trim().min(1).optional(),
  fps: z.number().finite().positive().optional(),
  durationMs: z.number().finite().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  segments: z.array(VideoSegmentInputSchema).optional(),
  markers: z.array(VideoMarkerInputSchema).optional(),
});
export type VideoImportManifestItem = z.infer<
  typeof VideoImportManifestItemSchema
>;

export const VideoImportManifestSchema = z.object({
  version: z.number().int().positive().optional(),
  videos: z.array(VideoImportManifestItemSchema),
});
export type VideoImportManifest = z.infer<typeof VideoImportManifestSchema>;

// ---------------------------------------------------------------------------
// Audio Annotation Entities & DTOs
// ---------------------------------------------------------------------------

export const AudioDataResponseSchema = z.object({
  target: TargetRecordSchema,
  segments: z.array(VideoSegmentRecordSchema),
  markers: z.array(VideoMarkerRecordSchema),
  stats: VideoSegmentStatsSchema,
});
export type AudioDataResponse = z.infer<typeof AudioDataResponseSchema>;

export const UpsertAudioTargetRequestSchema = z.object({
  title: z.string().trim().min(1),
  ref: z.string().trim().min(1),
  meta: AudioTargetMetaSchema,
  segments: z.array(VideoSegmentInputSchema).optional(),
  markers: z.array(VideoMarkerInputSchema).optional(),
});
export type UpsertAudioTargetRequest = z.infer<
  typeof UpsertAudioTargetRequestSchema
>;

export const AudioImportManifestItemSchema = z.object({
  path: z.string().trim().min(1),
  title: z.string().trim().min(1).optional(),
  durationMs: z.number().finite().nonnegative().optional(),
  sampleRate: z.number().int().positive().optional(),
  channels: z.number().int().positive().optional(),
  bitrate: z.number().finite().positive().optional(),
  segments: z.array(VideoSegmentInputSchema).optional(),
  markers: z.array(VideoMarkerInputSchema).optional(),
});
export type AudioImportManifestItem = z.infer<
  typeof AudioImportManifestItemSchema
>;

export const AudioImportManifestSchema = z.object({
  version: z.number().int().positive().optional(),
  audios: z.array(AudioImportManifestItemSchema),
});
export type AudioImportManifest = z.infer<typeof AudioImportManifestSchema>;

export const UpdateVideoSegmentRequestSchema = z.object({
  editedText: z.string().nullable().optional(),
  approved: z.boolean().optional(),
});
export type UpdateVideoSegmentRequest = z.infer<
  typeof UpdateVideoSegmentRequestSchema
>;

export const ApproveAllSegmentsRequestSchema = z.object({
  approved: z.boolean(),
});
export type ApproveAllSegmentsRequest = z.infer<
  typeof ApproveAllSegmentsRequestSchema
>;

export const CreateVideoMarkerRequestSchema = z.object({
  kind: VideoMarkerKindSchema,
  label: z.string().trim().min(1),
  summary: z.string().nullable().optional(),
  timeMs: z.number().finite().nonnegative(),
  frame: z.number().int().nonnegative().nullable().optional(),
  xPct: z.number().finite().min(0).max(100).nullable().optional(),
  yPct: z.number().finite().min(0).max(100).nullable().optional(),
  createdBy: VideoMarkerCreatorSchema.optional(),
});
export type CreateVideoMarkerRequest = z.infer<
  typeof CreateVideoMarkerRequestSchema
>;

export const VideoTranscriptDiffItemSchema = z.object({
  targetId: z.string().min(1),
  targetKind: z.enum(['video', 'audio']).optional(),
  targetTitle: z.string().min(1),
  targetRef: z.string().min(1),
  videoAbsPath: z.string().min(1).optional(),
  audioAbsPath: z.string().min(1).optional(),
  segmentId: z.string().min(1),
  seqNo: z.number().int().positive(),
  startMs: z.number().finite().nonnegative(),
  endMs: z.number().finite().nonnegative(),
  startFrame: z.number().int().nonnegative().nullable().optional(),
  endFrame: z.number().int().nonnegative().nullable().optional(),
  speaker: z.string().nullable().optional(),
  originalText: z.string(),
  editedText: z.string(),
  approved: z.boolean(),
});
export type VideoTranscriptDiffItem = z.infer<
  typeof VideoTranscriptDiffItemSchema
>;

export const ExportPayloadSchema = z.object({
  workspacePath: z.string().min(1),
  targetUrl: z.string().nullable(),
  exportedAt: z.string().min(1),
  count: z.number().int().nonnegative(),
  remarks: z.array(RemarkWithRelationsSchema),
  transcriptDiffs: z.array(VideoTranscriptDiffItemSchema).optional(),
});
export type ExportPayload = z.infer<typeof ExportPayloadSchema>;

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

// ---------------------------------------------------------------------------
// Server Startup Contract (Shared between @ars/cli and @ars/server)
// ---------------------------------------------------------------------------

export interface StartArsServerOptions {
  workspaceRoot: string;
  targetUrl?: string | null;
  port?: number;
  proxyPort?: number;
}

export interface RunningArsServer {
  serverPort: number;
  proxyPort: number | null;
  serverUrl: string;
  proxyUrl: string | null;
  close(): Promise<void>;
}

export interface ArsServerModule {
  startArsServer(options: StartArsServerOptions): Promise<RunningArsServer>;
}
