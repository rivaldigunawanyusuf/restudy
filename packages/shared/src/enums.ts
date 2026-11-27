export const UserRole = {
  STUDENT: 'STUDENT',
  CLUB_LEADER: 'CLUB_LEADER',
  PEER_MENTOR: 'PEER_MENTOR',
  CAMPUS_STAFF: 'CAMPUS_STAFF',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ClubMemberRole = {
  CAPTAIN: 'CAPTAIN',
  MENTOR: 'MENTOR',
  MEMBER: 'MEMBER',
} as const;
export type ClubMemberRole = (typeof ClubMemberRole)[keyof typeof ClubMemberRole];

export const StudyVibePreset = {
  EXAM_DRILL: 'EXAM_DRILL',
  HOMEWORK_JAM: 'HOMEWORK_JAM',
  CONCEPT_REVIEW: 'CONCEPT_REVIEW',
  SILENT_SPRINT: 'SILENT_SPRINT',
} as const;
export type StudyVibePreset = (typeof StudyVibePreset)[keyof typeof StudyVibePreset];

export const KudosBadge = {
  CLEAR_EXPLAINER: 'CLEAR_EXPLAINER',
  GREAT_MCQ: 'GREAT_MCQ',
  ON_TIME_HERO: 'ON_TIME_HERO',
} as const;
export type KudosBadge = (typeof KudosBadge)[keyof typeof KudosBadge];

export const Gender = {
  FEMALE: 'FEMALE',
  MALE: 'MALE',
  UNSPECIFIED: 'UNSPECIFIED',
} as const;
export type Gender = (typeof Gender)[keyof typeof Gender];

export const MeetStatus = {
  SCHEDULED: 'SCHEDULED',
  CHECKIN_OPEN: 'CHECKIN_OPEN',
  ACTIVE: 'ACTIVE',
  QUIZ_ACTIVE: 'QUIZ_ACTIVE',
  COMPLETED: 'COMPLETED',
  AUTO_RELEASED: 'AUTO_RELEASED',
  CANCELLED: 'CANCELLED',
} as const;
export type MeetStatus = (typeof MeetStatus)[keyof typeof MeetStatus];

// Matches the PostgreSQL btree_gist partial exclusion index predicate.
export const ACTIVE_MEET_STATUSES = [
  MeetStatus.SCHEDULED,
  MeetStatus.CHECKIN_OPEN,
  MeetStatus.ACTIVE,
  MeetStatus.QUIZ_ACTIVE,
] as const;

export const ComfortTag = {
  GIRLS_ONLY: 'GIRLS_ONLY',
  SILENT_FOCUS: 'SILENT_FOCUS',
  PEER_MENTOR_ASSISTED: 'PEER_MENTOR_ASSISTED',
} as const;
export type ComfortTag = (typeof ComfortTag)[keyof typeof ComfortTag];

export const ParticipantStatus = {
  CONFIRMED: 'CONFIRMED',
  WAITLISTED: 'WAITLISTED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
} as const;
export type ParticipantStatus = (typeof ParticipantStatus)[keyof typeof ParticipantStatus];

export const PodLiveStatus = {
  AVAILABLE: 'AVAILABLE',
  GRACE_PERIOD: 'GRACE_PERIOD',
  OCCUPIED: 'OCCUPIED',
  MAINTENANCE: 'MAINTENANCE',
  CLOSED: 'CLOSED',
} as const;
export type PodLiveStatus = (typeof PodLiveStatus)[keyof typeof PodLiveStatus];

export const McqOption = {
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
} as const;
export type McqOption = (typeof McqOption)[keyof typeof McqOption];

export const ErrorCode = {
  SEAT_FULL: 'SEAT_FULL',
  POD_CONFLICT: 'POD_CONFLICT',
  COMFORT_FILTER_DENIED: 'COMFORT_FILTER_DENIED',
  QR_EXPIRED: 'QR_EXPIRED',
  QR_INVALID: 'QR_INVALID',
  GEOFENCE_OUT_OF_RANGE: 'GEOFENCE_OUT_OF_RANGE',
  COOLDOWN_ACTIVE: 'COOLDOWN_ACTIVE',
  OUTSIDE_OPERATING_HOURS: 'OUTSIDE_OPERATING_HOURS',
  OVERLAPPING_USER_MEET: 'OVERLAPPING_USER_MEET',
  ALREADY_JOINED: 'ALREADY_JOINED',
  CHECKIN_WINDOW_CLOSED: 'CHECKIN_WINDOW_CLOSED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
