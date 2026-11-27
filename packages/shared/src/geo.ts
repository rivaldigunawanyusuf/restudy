export const DEFAULT_CHECKIN_RADIUS_METERS = 150;
export const MAX_GPS_ACCURACY_BUFFER_METERS = 50;

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export interface GeofenceInput {
  userLat: number;
  userLng: number;
  accuracyMeters?: number;
  buildingLat: number;
  buildingLng: number;
  maxRadiusMeters?: number;
  bypassGeo?: boolean;
}

export interface GeofenceEvaluation {
  allowed: boolean;
  distanceMeters: number;
  effectiveRadiusMeters: number;
  bypassed: boolean;
}

export function evaluateGeofence(input: GeofenceInput): GeofenceEvaluation {
  const distanceMeters = haversineDistanceMeters(
    input.userLat,
    input.userLng,
    input.buildingLat,
    input.buildingLng,
  );
  const baseRadius = input.maxRadiusMeters ?? DEFAULT_CHECKIN_RADIUS_METERS;
  const clampedAccuracy = Math.min(Math.max(input.accuracyMeters ?? 0, 0), MAX_GPS_ACCURACY_BUFFER_METERS);
  const effectiveRadiusMeters = baseRadius + clampedAccuracy;
  const bypassed = Boolean(input.bypassGeo);

  return {
    allowed: bypassed || distanceMeters <= effectiveRadiusMeters,
    distanceMeters: Math.round(distanceMeters * 100) / 100,
    effectiveRadiusMeters,
    bypassed,
  };
}
