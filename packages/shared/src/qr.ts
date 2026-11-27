export const QR_PREFIX = 'RST1';
export const QR_STEP_MS = 30_000;
const QR_SIGNATURE_HEX_LENGTH = 16;

export interface ParsedQrToken {
  prefix: typeof QR_PREFIX;
  podId: string;
  step: number;
  signature: string;
}

export function getQrTimeStep(timestampMs = Date.now()): number {
  return Math.floor(timestampMs / QR_STEP_MS);
}

export function getQrStepExpiresAt(step: number): Date {
  return new Date((step + 1) * QR_STEP_MS);
}

export function buildQrPayload(podId: string, step: number): string {
  return `${podId}:${step}`;
}

export function formatQrToken(podId: string, step: number, signature: string): string {
  return `${QR_PREFIX}:${podId}:${step}:${signature}`;
}

export function parseQrToken(raw: string): ParsedQrToken | null {
  const trimmed = raw.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 4) {
    return null;
  }

  const [prefix, podId, stepRaw, signature] = parts;
  if (
    prefix !== QR_PREFIX ||
    !podId ||
    !stepRaw ||
    !signature ||
    !/^\d+$/.test(stepRaw) ||
    !/^[0-9a-f]{16}$/i.test(signature)
  ) {
    return null;
  }

  const step = Number(stepRaw);
  if (!Number.isSafeInteger(step)) {
    return null;
  }

  return {
    prefix: QR_PREFIX,
    podId,
    step,
    signature: signature.toLowerCase(),
  };
}

function getWebCryptoSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto SubtleCrypto is unavailable in this runtime.');
  }
  return subtle;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signQrPayload(secret: string, payload: string): Promise<string> {
  const subtle = getWebCryptoSubtle();
  const encoder = new TextEncoder();
  const key = await subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signatureBuffer = await subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(signatureBuffer)).slice(0, QR_SIGNATURE_HEX_LENGTH);
}

export async function generateRotatingQrToken(
  podId: string,
  secret: string,
  timestampMs = Date.now(),
): Promise<{ token: string; step: number; expiresAt: Date }> {
  const step = getQrTimeStep(timestampMs);
  const payload = buildQrPayload(podId, step);
  const signature = await signQrPayload(secret, payload);
  return {
    token: formatQrToken(podId, step, signature),
    step,
    expiresAt: getQrStepExpiresAt(step),
  };
}

export interface VerifyQrInput {
  token: string;
  expectedPodId: string;
  secret: string;
  nowMs?: number;
  stepTolerance?: number;
}

export type QrVerificationResult =
  | { valid: true; parsed: ParsedQrToken }
  | { valid: false; reason: 'MALFORMED' | 'POD_MISMATCH' | 'EXPIRED' | 'BAD_SIGNATURE' };

export async function verifyRotatingQrToken(input: VerifyQrInput): Promise<QrVerificationResult> {
  const parsed = parseQrToken(input.token);
  if (!parsed) {
    return { valid: false, reason: 'MALFORMED' };
  }

  if (parsed.podId !== input.expectedPodId) {
    return { valid: false, reason: 'POD_MISMATCH' };
  }

  const expectedSignature = await signQrPayload(
    input.secret,
    buildQrPayload(parsed.podId, parsed.step),
  );
  if (!constantTimeEqual(parsed.signature, expectedSignature)) {
    return { valid: false, reason: 'BAD_SIGNATURE' };
  }

  const currentStep = getQrTimeStep(input.nowMs);
  const tolerance = input.stepTolerance ?? 1;
  if (Math.abs(parsed.step - currentStep) > tolerance) {
    return { valid: false, reason: 'EXPIRED' };
  }

  return { valid: true, parsed };
}
