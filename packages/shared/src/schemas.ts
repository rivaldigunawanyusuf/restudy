import { z } from 'zod';
import { ComfortTag, ErrorCode, KudosBadge, McqOption, StudyVibePreset } from './enums.js';

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum([
      ErrorCode.SEAT_FULL,
      ErrorCode.POD_CONFLICT,
      ErrorCode.COMFORT_FILTER_DENIED,
      ErrorCode.QR_EXPIRED,
      ErrorCode.QR_INVALID,
      ErrorCode.GEOFENCE_OUT_OF_RANGE,
      ErrorCode.COOLDOWN_ACTIVE,
      ErrorCode.OUTSIDE_OPERATING_HOURS,
      ErrorCode.OVERLAPPING_USER_MEET,
      ErrorCode.ALREADY_JOINED,
      ErrorCode.CHECKIN_WINDOW_CLOSED,
      ErrorCode.UNAUTHORIZED,
      ErrorCode.FORBIDDEN,
      ErrorCode.NOT_FOUND,
      ErrorCode.VALIDATION_ERROR,
      ErrorCode.INTERNAL_ERROR,
    ]),
    message: z.string(),
    details: z.record(z.unknown()).default({}),
  }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const UpdateUserCoursesSchema = z.object({
  courseIds: z.array(z.string().uuid()).min(1).max(12),
});
export type UpdateUserCoursesDto = z.infer<typeof UpdateUserCoursesSchema>;

export const McqInputSchema = z
  .object({
    syllabusTopicId: z.string().uuid().optional().nullable(),
    questionText: z.string().trim().min(15).max(500),
    optionA: z.string().trim().min(1).max(200),
    optionB: z.string().trim().min(1).max(200),
    optionC: z.string().trim().min(1).max(200),
    optionD: z.string().trim().min(1).max(200),
    correctOption: z.enum([McqOption.A, McqOption.B, McqOption.C, McqOption.D]),
    explanation: z.string().trim().max(300).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    const normalized = [val.optionA, val.optionB, val.optionC, val.optionD].map((opt) =>
      opt.toLowerCase(),
    );
    if (new Set(normalized).size !== 4) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'All four MCQ options (A, B, C, D) must be distinct.',
        path: ['optionA'],
      });
    }
  });
export type McqInputDto = z.infer<typeof McqInputSchema>;

export const ComfortTagSchema = z.enum([
  ComfortTag.GIRLS_ONLY,
  ComfortTag.SILENT_FOCUS,
  ComfortTag.PEER_MENTOR_ASSISTED,
]);

export const StudyVibePresetSchema = z.enum([
  StudyVibePreset.EXAM_DRILL,
  StudyVibePreset.HOMEWORK_JAM,
  StudyVibePreset.CONCEPT_REVIEW,
  StudyVibePreset.SILENT_SPRINT,
]);

export const CreateMeetSchema = z
  .object({
    podId: z.string().uuid(),
    courseId: z.string().uuid(),
    title: z.string().trim().min(4).max(160),
    goalNote: z.string().trim().max(500).optional().nullable(),
    startTime: z.string().datetime({ offset: true }),
    endTime: z.string().datetime({ offset: true }),
    seatLimit: z.number().int().min(2).max(12),
    comfortTags: z.array(ComfortTagSchema).max(3).default([]),
    vibePreset: StudyVibePresetSchema.default(StudyVibePreset.EXAM_DRILL),
    isClubFeatured: z.boolean().default(false),
    syllabusTopicIds: z.array(z.string().uuid()).min(1).max(5),
    initialMcq: McqInputSchema,
  })
  .superRefine((val, ctx) => {
    if (new Date(val.endTime) <= new Date(val.startTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endTime must be after startTime.',
        path: ['endTime'],
      });
    }
  });
export type CreateMeetDto = z.infer<typeof CreateMeetSchema>;

export const JoinMeetSchema = z.object({
  mcq: McqInputSchema,
});
export type JoinMeetDto = z.infer<typeof JoinMeetSchema>;

export const CheckinRequestSchema = z.object({
  token: z.string().trim().min(8),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(5000).optional(),
});
export type CheckinRequestDto = z.infer<typeof CheckinRequestSchema>;

export const SubmitQuizSchema = z.object({
  answers: z
    .array(
      z.object({
        mcqId: z.string().uuid(),
        selectedOption: z.enum([McqOption.A, McqOption.B, McqOption.C, McqOption.D]),
      }),
    )
    .min(1),
});
export type SubmitQuizDto = z.infer<typeof SubmitQuizSchema>;

export const PodBlockSchema = z
  .object({
    reason: z.string().trim().min(3).max(200),
    startTime: z.string().datetime({ offset: true }),
    endTime: z.string().datetime({ offset: true }),
  })
  .superRefine((val, ctx) => {
    if (new Date(val.endTime) <= new Date(val.startTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'endTime must be after startTime.',
        path: ['endTime'],
      });
    }
  });
export type PodBlockDto = z.infer<typeof PodBlockSchema>;

export const TelemetryEventSchema = z.object({
  meetId: z.string().uuid().optional().nullable(),
  eventType: z.string().trim().min(2).max(64),
  durationMs: z.number().int().min(0).optional().nullable(),
  metadata: z.record(z.unknown()).default({}),
});
export type TelemetryEventDto = z.infer<typeof TelemetryEventSchema>;

export const PushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});
export type PushSubscriptionDto = z.infer<typeof PushSubscriptionSchema>;

export const MAX_PDF_BYTES = 10 * 1024 * 1024;

export const PresignPdfUploadSchema = z.object({
  filename: z.string().trim().min(1).max(180),
  contentType: z.literal('application/pdf'),
  sizeBytes: z.number().int().positive().max(MAX_PDF_BYTES),
});
export type PresignPdfUploadDto = z.infer<typeof PresignPdfUploadSchema>;

export const AttachMeetMaterialSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PDF'),
    title: z.string().trim().min(2).max(150),
    fileKey: z.string().trim().min(3).max(400),
  }),
  z.object({
    type: z.literal('LINK'),
    title: z.string().trim().min(2).max(150),
    externalUrl: z
      .string()
      .trim()
      .url()
      .refine((url) => url.startsWith('https://'), 'External material URL must start with https://'),
  }),
]);
export type AttachMeetMaterialDto = z.infer<typeof AttachMeetMaterialSchema>;

export const PodScheduleQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.')
    .optional(),
});
export type PodScheduleQueryDto = z.infer<typeof PodScheduleQuerySchema>;

export const MeetFilterQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  courseIds: z.string().optional(),
  tag: ComfortTagSchema.optional(),
  openOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  clubFeatured: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  joined: z.enum(['me']).optional(),
});
export type MeetFilterQueryDto = z.infer<typeof MeetFilterQuerySchema>;

export const KioskStateQuerySchema = z.object({
  token: z.string().trim().min(4).max(128),
});
export type KioskStateQueryDto = z.infer<typeof KioskStateQuerySchema>;

export const HostQrQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  accuracy: z.coerce.number().min(0).max(5000).optional(),
});
export type HostQrQueryDto = z.infer<typeof HostQrQuerySchema>;

export const ToggleChecklistSchema = z.object({
  isCompleted: z.boolean(),
});
export type ToggleChecklistDto = z.infer<typeof ToggleChecklistSchema>;

export const SubmitKudosSchema = z.object({
  toUserId: z.string().uuid(),
  badge: z.enum([KudosBadge.CLEAR_EXPLAINER, KudosBadge.GREAT_MCQ, KudosBadge.ON_TIME_HERO]),
});
export type SubmitKudosDto = z.infer<typeof SubmitKudosSchema>;

export const UnsubscribePushSchema = z.object({
  endpoint: z.string().url().optional(),
});
export type UnsubscribePushDto = z.infer<typeof UnsubscribePushSchema>;

export const TogglePodMaintenanceSchema = z.object({
  isMaintenance: z.boolean(),
});
export type TogglePodMaintenanceDto = z.infer<typeof TogglePodMaintenanceSchema>;

export const CreateCourseSchema = z.object({
  code: z.string().trim().min(3).max(20).toUpperCase(),
  name: z.string().trim().min(3).max(150),
  department: z.string().trim().min(2).max(100),
  tagline: z.string().trim().min(4).max(240).optional(),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional(),
  syllabusTopics: z
    .array(
      z.object({
        weekNumber: z.number().int().min(1).max(16),
        title: z.string().trim().min(3).max(180),
      }),
    )
    .optional(),
});
export type CreateCourseDto = z.infer<typeof CreateCourseSchema>;

export const CreateSyllabusTopicSchema = z.object({
  weekNumber: z.number().int().min(1).max(16),
  title: z.string().trim().min(3).max(180),
});
export type CreateSyllabusTopicDto = z.infer<typeof CreateSyllabusTopicSchema>;

export const AdminAnalyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).optional(),
});
export type AdminAnalyticsQueryDto = z.infer<typeof AdminAnalyticsQuerySchema>;
