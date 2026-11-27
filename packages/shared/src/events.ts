export const SOCKET_NAMESPACE = '/ws' as const;

export const mapLiveRoom = () => 'map:live' as const;
export const meetRoom = (meetId: string) => `meet:${meetId}` as const;
export const kioskRoom = (podId: string) => `kiosk:${podId}` as const;

export const SOCKET_EVENTS = {
  POD_STATUS_UPDATED: 'pod:status_updated',
  MEET_STATE_CHANGED: 'meet:state_changed',
  MEET_SEAT_UPDATED: 'meet:seat_updated',
  MEET_CHECKIN_RECORDED: 'meet:checkin_recorded',
  CHECKLIST_TOGGLED: 'checklist:toggled',
  KIOSK_QR_ROTATED: 'kiosk:qr_rotated',
} as const;

export const MEET_LIFECYCLE_QUEUE = 'meet-lifecycle' as const;

export const MEET_LIFECYCLE_JOBS = {
  REMIND_15M: 'remind-15m',
  OPEN_CHECKIN: 'open-checkin',
  AUTO_RELEASE_CHECK: 'auto-release-check',
  START_QUIZ: 'start-quiz',
  COMPLETE_MEET: 'complete-meet',
} as const;
