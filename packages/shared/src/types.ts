import type {
  ClubMemberRole,
  ComfortTag,
  Gender,
  KudosBadge,
  McqOption,
  MeetStatus,
  ParticipantStatus,
  PodLiveStatus,
  StudyVibePreset,
  UserRole,
} from './enums.js';

export interface SafeUserProfile {
  id: string;
  email: string;
  nim: string;
  fullName: string;
  role: UserRole;
  gender: Gender;
  reliabilityScore: number;
  consecutiveNoShows: number;
  bookingCooldownUntil: string | null;
  enrolledCourseIds: string[];
  needsOnboarding: boolean;
}

export interface DemoAccountSummary {
  email: string;
  fullName: string;
  nim: string;
  role: UserRole;
  personaLabel: string;
  hasEnrolledCourses: boolean;
}

export interface AuthSessionResponse {
  accessToken: string;
  user: SafeUserProfile;
}

export interface UserStatsResponse {
  reliabilityScore: number;
  consecutiveNoShows: number;
  bookingCooldownUntil: string | null;
  enrolledCoursesCount: number;
  upcomingMeetsCount: number;
  completedMeetsCount: number;
  ledClubsCount: number;
  kudosCounts: {
    CLEAR_EXPLAINER: number;
    GREAT_MCQ: number;
    ON_TIME_HERO: number;
    total: number;
  };
}

export interface PublicClubLeaderSummary {
  id: string;
  displayName: string;
  initials: string;
  clubRole: ClubMemberRole;
}

export interface SyllabusTopicItem {
  id: string;
  courseId: string;
  weekNumber: number;
  title: string;
  sortOrder: number;
}

export interface CourseWithTopics {
  id: string;
  code: string;
  name: string;
  faculty: string;
  clubName: string;
  clubBio: string | null;
  accentHex: string;
  isActive: boolean;
  memberCount: number;
  activeMeetCount: number;
  viewerClubRole: ClubMemberRole | null;
  leaders: PublicClubLeaderSummary[];
  topics: SyllabusTopicItem[];
}

export interface BuildingSummary {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  checkinRadiusMeters: number;
  openTimeWib: string;
  closeTimeWib: string;
}

export interface PodActiveMeetSummary {
  id: string;
  title: string;
  courseCode: string;
  courseName: string;
  startTime: string;
  endTime: string;
  startTimeWib: string;
  endTimeWib: string;
  status: MeetStatus;
  confirmedCount: number;
  seatLimit: number;
  checkedInCount: number;
  comfortTags: ComfortTag[];
}

export interface PodLiveItem {
  id: string;
  code: string;
  name: string;
  capacity: number;
  floorX: number;
  floorY: number;
  floorW: number;
  floorH: number;
  isMaintenance: boolean;
  liveStatus: PodLiveStatus;
  activeMeetSummary: PodActiveMeetSummary | null;
  nextFreeSlotWib: string | null;
}

export interface PodLiveResponse {
  building: BuildingSummary;
  serverTimeUtc: string;
  currentWibDate: string;
  currentWibTime: string;
  isWithinOperatingHours: boolean;
  pods: PodLiveItem[];
}

export type PodSlotState = 'AVAILABLE' | 'BOOKED' | 'BLOCKED' | 'MAINTENANCE';

export interface PodSlotItem {
  startWib: string;
  endWib: string;
  startUtc: string;
  endUtc: string;
  state: PodSlotState;
  label: string;
  meetId: string | null;
  courseCode: string | null;
}

export interface PodScheduleResponse {
  pod: {
    id: string;
    code: string;
    name: string;
    capacity: number;
    isMaintenance: boolean;
  };
  building: BuildingSummary;
  date: string;
  slots: PodSlotItem[];
}

export interface MeetEligibility {
  canJoin: boolean;
  reason: string | null;
  viewerStatus: ParticipantStatus | null;
  isHost: boolean;
}

export interface PublicRosterMember {
  userId: string;
  displayName: string;
  initials: string;
  role: UserRole;
  isHost: boolean;
  checkedIn: boolean;
  waitlistPosition: number | null;
}

export interface MeetCardSummary {
  id: string;
  title: string;
  goalNote: string | null;
  startTime: string;
  endTime: string;
  wibDate: string;
  startTimeWib: string;
  endTimeWib: string;
  seatLimit: number;
  confirmedCount: number;
  waitlistCount: number;
  comfortTags: ComfortTag[];
  vibePreset: StudyVibePreset;
  isClubFeatured: boolean;
  status: MeetStatus;
  course: {
    id: string;
    code: string;
    name: string;
    clubName: string;
  };
  pod: {
    id: string;
    code: string;
    name: string;
    capacity: number;
  };
  host: {
    id: string;
    fullName: string;
    initials: string;
    isPeerMentor: boolean;
    isClubLeader: boolean;
  };
  topicTitles: string[];
  rosterPreview: PublicRosterMember[];
  eligibility: MeetEligibility;
}

export interface MeetMaterialSummary {
  id: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  hasFile: boolean;
  externalUrl: string | null;
}

export interface MeetDetailSummary extends MeetCardSummary {
  checklist: Array<{
    id: string;
    syllabusTopicId: string;
    weekNumber: number;
    title: string;
    isCompleted: boolean;
    completedBy: string | null;
    completedAt: string | null;
  }>;
  materials: MeetMaterialSummary[];
  mcqCount: number;
  confirmedRoster: PublicRosterMember[];
  waitlistRoster: PublicRosterMember[];
  canUploadMaterial: boolean;
}

export interface JoinMeetResponse {
  participantStatus: ParticipantStatus;
  waitlistPosition: number | null;
  meet: MeetDetailSummary;
}

export interface LeaveMeetResponse {
  action: 'LEFT_MEET' | 'MEET_CANCELLED';
  reliabilityPenaltyApplied: number;
  promotedUserId: string | null;
}

export interface KioskDemoLinkItem {
  podId: string;
  code: string;
  name: string;
  kioskToken: string;
  kioskUrlPath: string;
}

export interface RotatingQrPayload {
  token: string;
  qrDataUrl: string;
  step: number;
  expiresAt: string;
  serverTimeUtc: string;
}

export interface KioskPodStateResponse {
  pod: PodLiveItem;
  building: BuildingSummary;
  qr: RotatingQrPayload;
}

export interface HostQrResponse {
  meetId: string;
  podId: string;
  podCode: string;
  geofence: {
    distanceMeters: number;
    effectiveRadiusMeters: number;
    bypassed: boolean;
  };
  qr: RotatingQrPayload;
}

export interface CheckinResponse {
  alreadyCheckedIn: boolean;
  checkedInAt: string;
  checkedInCount: number;
  distanceMeters: number;
  effectiveRadiusMeters: number;
  geofenceBypassed: boolean;
  meet: MeetDetailSummary;
}

export interface ToggleChecklistResponse {
  meetId: string;
  itemId: string;
  isCompleted: boolean;
  completedBy: string | null;
  completedAt: string | null;
}

export interface PodStatusUpdatedPayload {
  podId: string;
  status: PodLiveStatus;
  activeMeetSummary: PodActiveMeetSummary | null;
  nextFreeSlotWib: string | null;
}

export interface MeetStateChangedPayload {
  meetId: string;
  status: MeetStatus;
  timestamp: string;
}

export interface MeetSeatUpdatedPayload {
  meetId: string;
  confirmedCount: number;
  waitlistCount: number;
  seatLimit: number;
}

export interface MeetCheckinRecordedPayload {
  meetId: string;
  userId: string;
  checkedInCount: number;
}

export interface ChecklistToggledPayload {
  meetId: string;
  itemId: string;
  isCompleted: boolean;
  completedBy: string | null;
  completedAt: string | null;
}

export interface KioskQrRotatedPayload {
  podId: string;
  token: string;
  qrDataUrl: string;
  expiresAt: string;
}

export interface PresignPdfUploadResponse {
  uploadUrl: string;
  fileKey: string;
  expiresInSeconds: number;
  maxSizeBytes: number;
}

export interface QuizQuestionPublicItem {
  mcqId: string;
  questionText: string;
  options: Record<McqOption, string>;
  authorPublicHandle: string;
  syllabusTopicTitle: string | null;
}

export interface QuizAttemptAnswerDetail {
  mcqId: string;
  questionText: string;
  options: Record<McqOption, string>;
  selectedOption: McqOption;
  correctOption: McqOption;
  isCorrect: boolean;
  explanation: string | null;
}

export interface QuizAttemptSummary {
  attemptId: string;
  totalQuestions: number;
  correctCount: number;
  scorePercent: number;
  startedAt: string;
  submittedAt: string;
  answers: QuizAttemptAnswerDetail[];
}

export interface QuizKudosRecipient {
  userId: string;
  publicHandle: string;
  displayName: string;
  roleBadge: ClubMemberRole | 'HOST';
  alreadyGivenBadge: KudosBadge | null;
}

export interface QuizSessionResponse {
  meetId: string;
  meetTitle: string;
  courseCode: string;
  meetStatus: MeetStatus;
  canStartEarly: boolean;
  isParticipantCheckedIn: boolean;
  eligibleCount: number;
  totalPoolCount: number;
  excludedSelfAuthoredCount: number;
  questions: QuizQuestionPublicItem[];
  attempt: QuizAttemptSummary | null;
  kudosRecipients: QuizKudosRecipient[];
}

export interface SubmitKudosResponse {
  kudosId: string;
  meetId: string;
  toUserId: string;
  badge: KudosBadge;
  createdAt: string;
}

export interface PastMeetArchiveItem {
  meetId: string;
  title: string;
  courseCode: string;
  courseName: string;
  podCode: string;
  podName: string;
  buildingName: string;
  startTime: string;
  endTime: string;
  status: MeetStatus;
  vibePreset: StudyVibePreset;
  wasHost: boolean;
  checkedIn: boolean;
  attempt: QuizAttemptSummary | null;
  receivedKudos: Array<{
    badge: KudosBadge;
    count: number;
  }>;
}

export interface PushStatusResponse {
  enabled: boolean;
  subscriptionCount: number;
  vapidPublicKey: string | null;
}

export interface AdminPodBlockItem {
  id: string;
  podId: string;
  podCode: string;
  podName: string;
  reason: string;
  startTime: string;
  endTime: string;
  createdAt: string;
}

export interface AdminAnalyticsResponse {
  windowDays: number;
  totals: {
    totalMeets: number;
    completedMeets: number;
    autoReleasedMeets: number;
    cancelledMeets: number;
    activeOrScheduledMeets: number;
    totalConfirmedSeats: number;
    checkedInSeats: number;
    noShowSeats: number;
    quizAttemptCount: number;
    avgQuizScorePercent: number | null;
    totalKudosCount: number;
    telemetryEventCount: number;
  };
  rates: {
    checkInRatePercent: number;
    autoReleaseRatePercent: number;
    quizCompletionRatePercent: number;
  };
  topCourses: Array<{
    courseId: string;
    code: string;
    name: string;
    meetCount: number;
    checkedInSeats: number;
  }>;
  podUtilization: Array<{
    podId: string;
    code: string;
    name: string;
    buildingName: string;
    isMaintenance: boolean;
    meetCount: number;
    activeBlocksCount: number;
  }>;
  telemetryBreakdown: Array<{
    eventType: string;
    count: number;
    avgDurationMs: number | null;
  }>;
}
