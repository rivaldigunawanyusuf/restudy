export const CAMPUS_TIMEZONE = 'Asia/Jakarta' as const;
export const DEFAULT_OPEN_TIME_WIB = '09:00';
export const DEFAULT_CLOSE_TIME_WIB = '18:00';
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface WibParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getWibParts(dateInput: Date | string): WibParts {
  // Asia/Jakarta is permanently UTC+7 with no daylight saving transitions.
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatWibDate(date: Date | string): string {
  const p = getWibParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function formatWibTime(date: Date | string): string {
  const p = getWibParts(date);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function wibDateTimeToUtc(dateYmd: string, timeHm: string): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeHm);
  if (!dateMatch || !timeMatch) {
    throw new Error(`Invalid WIB date/time input: ${dateYmd} ${timeHm}`);
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? '0');

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - WIB_OFFSET_MS;
  return new Date(utcMs);
}

function parseMinutesOfDay(timeHm: string): number {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(timeHm);
  if (!match) {
    throw new Error(`Invalid HH:mm time string: ${timeHm}`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export interface OperatingHoursValidation {
  valid: boolean;
  reason?: string;
}

export function validateOperatingHoursWib(
  startUtc: Date,
  endUtc: Date,
  openTimeWib = DEFAULT_OPEN_TIME_WIB,
  closeTimeWib = DEFAULT_CLOSE_TIME_WIB,
): OperatingHoursValidation {
  if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime())) {
    return { valid: false, reason: 'Invalid start or end timestamp.' };
  }
  if (endUtc <= startUtc) {
    return { valid: false, reason: 'End time must be after start time.' };
  }

  const startDate = formatWibDate(startUtc);
  const endDate = formatWibDate(endUtc);
  if (startDate !== endDate) {
    return { valid: false, reason: 'Study meet must start and end on the same WIB calendar day.' };
  }

  const startParts = getWibParts(startUtc);
  const endParts = getWibParts(endUtc);
  const startMinutes = startParts.hour * 60 + startParts.minute;
  const endMinutes = endParts.hour * 60 + endParts.minute;
  const openMinutes = parseMinutesOfDay(openTimeWib);
  const closeMinutes = parseMinutesOfDay(closeTimeWib);

  if (startMinutes < openMinutes || endMinutes > closeMinutes) {
    return {
      valid: false,
      reason: `Bookings must fall within campus operating hours (${openTimeWib.slice(0, 5)}-${closeTimeWib.slice(0, 5)} WIB).`,
    };
  }

  return { valid: true };
}
