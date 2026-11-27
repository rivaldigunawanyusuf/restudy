import { MAX_PDF_BYTES } from '@restudy/shared';

const PDF_MAGIC_PREFIX = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC_PREFIX.length) {
    return false;
  }
  return PDF_MAGIC_PREFIX.every((expected, idx) => bytes[idx] === expected);
}

export function sanitizePdfFilename(rawFilename: string): string {
  const base = rawFilename.split(/[/\\]/).pop() ?? 'study-material.pdf';
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const withExtension = cleaned.endsWith('.pdf') ? cleaned : `${cleaned || 'study-material'}.pdf`;
  return withExtension.slice(0, 120);
}

export function isAllowedPdfSize(sizeBytes: number): boolean {
  return Number.isInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= MAX_PDF_BYTES;
}

export function buildPdfObjectKey(userId: string, uuid: string, rawFilename: string): string {
  return `materials/${userId}/${uuid}-${sanitizePdfFilename(rawFilename)}`;
}
