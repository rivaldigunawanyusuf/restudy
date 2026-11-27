import { ComfortTag, ErrorCode, Gender, UserRole } from '@restudy/shared';

export interface ComfortEligibilityResult {
  eligible: boolean;
  code: ErrorCode | null;
  reason: string | null;
}

export function evaluateComfortEligibility(
  user: { role: UserRole; gender: Gender } | null,
  comfortTags: readonly string[],
  mode: 'JOIN' | 'HOST',
): ComfortEligibilityResult {
  if (mode === 'JOIN' && user?.role === UserRole.CAMPUS_STAFF) {
    return {
      eligible: false,
      code: ErrorCode.FORBIDDEN,
      reason: 'Campus staff accounts have read-only lobby access.',
    };
  }

  if (comfortTags.includes(ComfortTag.GIRLS_ONLY)) {
    if (!user) {
      return {
        eligible: false,
        code: ErrorCode.COMFORT_FILTER_DENIED,
        reason: 'Sign in with a verified female student account to join Girls Only sessions.',
      };
    }
    if (user.gender !== Gender.FEMALE) {
      return {
        eligible: false,
        code: ErrorCode.COMFORT_FILTER_DENIED,
        reason: 'Restricted to verified female students.',
      };
    }
  }

  if (mode === 'HOST' && comfortTags.includes(ComfortTag.PEER_MENTOR_ASSISTED)) {
    if (!user || user.role !== UserRole.PEER_MENTOR) {
      return {
        eligible: false,
        code: ErrorCode.COMFORT_FILTER_DENIED,
        reason: 'Only verified peer mentors can host Peer-Mentor Assisted sessions.',
      };
    }
  }

  return {
    eligible: true,
    code: null,
    reason: null,
  };
}
