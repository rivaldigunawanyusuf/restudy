import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';

export interface AppEnv {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  TEST_DATABASE_URL: string;
  REDIS_URL: string;
  S3_ENDPOINT: string;
  S3_PUBLIC_ENDPOINT: string;
  S3_REGION: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
  S3_BUCKET: string;
  JWT_SECRET: string;
  JWT_REFRESH_SECRET: string;
  ENABLE_DEMO_ACCOUNTS: boolean;
  DEV_BYPASS_GEO: boolean;
  WEB_ORIGIN: string;
}

let cachedEnv: AppEnv | null = null;

export function resetEnvCache(): void {
  cachedEnv = null;
}

function resolveDotEnvPath(): string | undefined {
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
    resolve(__dirname, '../../../../.env'),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

export function loadEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const envPath = resolveDotEnvPath();
  if (envPath) {
    dotenv.config({ path: envPath });
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    throw new Error('REDIS_URL environment variable is required.');
  }

  cachedEnv = {
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    PORT: Number(process.env.PORT ?? 4000),
    DATABASE_URL: databaseUrl,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? databaseUrl,
    REDIS_URL: redisUrl,
    S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
    S3_PUBLIC_ENDPOINT:
      process.env.S3_PUBLIC_ENDPOINT?.trim() || (process.env.S3_ENDPOINT ?? 'http://localhost:9000'),
    S3_REGION: process.env.S3_REGION ?? 'us-east-1',
    S3_ACCESS_KEY: process.env.S3_ACCESS_KEY ?? 'minioadmin',
    S3_SECRET_KEY: process.env.S3_SECRET_KEY ?? 'minioadmin',
    S3_BUCKET: process.env.S3_BUCKET ?? 'restudy-materials',
    JWT_SECRET: process.env.JWT_SECRET ?? 'dev-jwt-secret',
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? 'dev-jwt-refresh-secret',
    ENABLE_DEMO_ACCOUNTS: process.env.ENABLE_DEMO_ACCOUNTS
      ? process.env.ENABLE_DEMO_ACCOUNTS === 'true'
      : (process.env.NODE_ENV ?? 'development') !== 'production',
    DEV_BYPASS_GEO: process.env.DEV_BYPASS_GEO === 'true',
    WEB_ORIGIN: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
  };

  return cachedEnv;
}
