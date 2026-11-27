import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  ErrorCode,
  MAX_PDF_BYTES,
  type PresignPdfUploadDto,
  type PresignPdfUploadResponse,
} from '@restudy/shared';
import { AppError } from '../common/errors/app-error';
import { loadEnv } from '../config/env';
import { buildPdfObjectKey, hasPdfMagicBytes, isAllowedPdfSize } from './storage.utils';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client;
  private readonly presignClient: S3Client;
  private readonly bucket: string;
  private bucketReady = false;

  constructor() {
    const env = loadEnv();
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
    this.presignClient =
      env.S3_PUBLIC_ENDPOINT === env.S3_ENDPOINT
        ? this.client
        : new S3Client({
            endpoint: env.S3_PUBLIC_ENDPOINT,
            region: env.S3_REGION,
            forcePathStyle: true,
            credentials: {
              accessKeyId: env.S3_ACCESS_KEY,
              secretAccessKey: env.S3_SECRET_KEY,
            },
          });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureBucketExists();
    } catch (err: unknown) {
      this.logger.warn(
        `S3 bucket check deferred (MinIO/R2 may not be running yet): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async ensureBucketExists(): Promise<void> {
    if (this.bucketReady) {
      return;
    }

    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.bucketReady = true;
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.bucketReady = true;
    }
  }

  async createPresignedPdfUpload(
    userId: string,
    dto: PresignPdfUploadDto,
  ): Promise<PresignPdfUploadResponse> {
    if (!isAllowedPdfSize(dto.sizeBytes)) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `PDF size must be between 1 byte and ${MAX_PDF_BYTES} bytes (10 MB).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.ensureBucketExists();

    const fileKey = buildPdfObjectKey(userId, randomUUID(), dto.filename);
    const expiresInSeconds = 300;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
      ContentType: 'application/pdf',
    });

    const uploadUrl = await getSignedUrl(this.presignClient, command, { expiresIn: expiresInSeconds });

    return {
      uploadUrl,
      fileKey,
      expiresInSeconds,
      maxSizeBytes: MAX_PDF_BYTES,
    };
  }

  async createPresignedDownloadUrl(fileKey: string): Promise<{ downloadUrl: string; expiresInSeconds: number }> {
    if (!fileKey.startsWith('materials/')) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'Invalid storage file key.', HttpStatus.BAD_REQUEST);
    }

    await this.ensureBucketExists();
    const expiresInSeconds = 300;
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: fileKey,
    });
    const downloadUrl = await getSignedUrl(this.presignClient, command, { expiresIn: expiresInSeconds });
    return { downloadUrl, expiresInSeconds };
  }

  async verifyUploadedPdfObject(fileKey: string): Promise<{ sizeBytes: number }> {
    await this.ensureBucketExists();

    const head = await this.client.send(
      new HeadObjectCommand({ Bucket: this.bucket, Key: fileKey }),
    );
    const contentLength = head.ContentLength ?? 0;

    if (!isAllowedPdfSize(contentLength)) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: fileKey }));
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'Uploaded PDF exceeds the 10 MB limit or is empty.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const obj = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: fileKey,
        Range: 'bytes=0-4',
      }),
    );

    const bytes = obj.Body ? await obj.Body.transformToByteArray() : new Uint8Array();
    if (!hasPdfMagicBytes(bytes)) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: fileKey }));
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'File signature verification failed: only valid PDF files (%PDF-) are allowed.',
        HttpStatus.BAD_REQUEST,
      );
    }

    return { sizeBytes: contentLength };
  }
}
