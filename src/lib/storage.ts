import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '@/lib/api-error';

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const MAX_GENERAL_ASSET_BYTES = 50 * 1024 * 1024;
export const MAX_VIDEO_ASSET_BYTES = 500 * 1024 * 1024;

export const ALLOWED_PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;

export const ALLOWED_CLIENT_ASSET_MIME_TYPES = [
  ...ALLOWED_PROOF_MIME_TYPES,
  ...ALLOWED_VIDEO_MIME_TYPES,
  'application/zip',
] as const;

export type AllowedProofMimeType = (typeof ALLOWED_PROOF_MIME_TYPES)[number];
export type AllowedClientAssetMimeType = (typeof ALLOWED_CLIENT_ASSET_MIME_TYPES)[number];

export interface StorageProvider {
  readonly kind: 'b2' | 'local';
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getObjectBuffer(key: string): Promise<Buffer>;
  headObject(key: string): Promise<{ sizeBytes: number } | null>;
  getSignedDownloadUrl(key: string, expiresSeconds?: number): Promise<string | null>;
  getSignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresSeconds?: number;
  }): Promise<string | null>;
}

const ISO_BMFF_BOXES = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip']);

function hasMagicSignature(buf: Buffer, mimeType: AllowedClientAssetMimeType): boolean {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'application/zip') {
    return (
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      ((buf[2] === 0x03 && buf[3] === 0x04) || (buf[2] === 0x05 && buf[3] === 0x06))
    );
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return buf.length >= 8 && ISO_BMFF_BOXES.has(buf.subarray(4, 8).toString('ascii'));
  }
  if (mimeType === 'video/webm') {
    return (
      buf.length >= 4 &&
      buf[0] === 0x1a &&
      buf[1] === 0x45 &&
      buf[2] === 0xdf &&
      buf[3] === 0xa3
    );
  }
  return false;
}

function validateBufferedUpload<T extends AllowedClientAssetMimeType>(
  buf: Buffer,
  mimeType: string,
  allowlist: readonly T[],
  maxBytes: number,
  disallowedMessage: string,
): T {
  if (!buf || buf.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Uploaded file is empty');
  }
  const maxMb = Math.round(maxBytes / (1024 * 1024));
  if (buf.length > maxBytes) {
    throw new AppError(422, 'VALIDATION_ERROR', `File size exceeds the ${maxMb} MB limit`);
  }
  const normalizedMime = mimeType.toLowerCase().trim() as T;
  if (!allowlist.includes(normalizedMime)) {
    throw new AppError(422, 'VALIDATION_ERROR', disallowedMessage);
  }
  if (!hasMagicSignature(buf, normalizedMime)) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'File contents do not match the declared file type',
    );
  }
  return normalizedMime;
}

export function validateProofUpload(buf: Buffer, mimeType: string): AllowedProofMimeType {
  return validateBufferedUpload(
    buf,
    mimeType,
    ALLOWED_PROOF_MIME_TYPES,
    MAX_PROOF_BYTES,
    'Only JPEG, PNG, WebP images, or PDF receipts are allowed',
  );
}

export function validateClientAssetUpload(
  buf: Buffer,
  mimeType: string,
): AllowedClientAssetMimeType {
  return validateBufferedUpload(
    buf,
    mimeType,
    ALLOWED_CLIENT_ASSET_MIME_TYPES,
    MAX_GENERAL_ASSET_BYTES,
    'Allowed files: MP4, MOV, WebM videos, JPEG/PNG/WebP images, PDF documents, or ZIP archives',
  );
}

export function validateClientAssetMetadata(params: {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKind: 'b2' | 'local';
}): { filename: string; mimeType: AllowedClientAssetMimeType; sizeBytes: number } {
  const filename = params.filename.trim();
  if (!filename) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Filename is required');
  }
  if (!Number.isInteger(params.sizeBytes) || params.sizeBytes <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'File size must be a positive integer');
  }
  const normalizedMime = params.mimeType.toLowerCase().trim() as AllowedClientAssetMimeType;
  if (!ALLOWED_CLIENT_ASSET_MIME_TYPES.includes(normalizedMime)) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Allowed files: MP4, MOV, WebM videos, JPEG/PNG/WebP images, PDF documents, or ZIP archives',
    );
  }

  const isVideo = (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(normalizedMime);
  const maxAllowedBytes =
    params.storageKind === 'local'
      ? MAX_GENERAL_ASSET_BYTES
      : isVideo
        ? MAX_VIDEO_ASSET_BYTES
        : MAX_GENERAL_ASSET_BYTES;

  if (params.sizeBytes > maxAllowedBytes) {
    const maxMb = Math.round(maxAllowedBytes / (1024 * 1024));
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `File exceeds the ${maxMb} MB limit for ${params.storageKind === 'local' ? 'local fallback uploads' : isVideo ? 'videos' : 'assets'}`,
    );
  }

  return { filename, mimeType: normalizedMime, sizeBytes: params.sizeBytes };
}

function sanitizeSegment(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 80);
}

export function buildSafeObjectKey(folder: string, scopeId: string, filename: string): string {
  const safeFolder = sanitizeSegment(folder) || 'uploads';
  const safeScope = sanitizeSegment(scopeId) || 'general';
  const safeFile = sanitizeSegment(filename) || 'file';
  const rand = crypto.randomBytes(6).toString('hex');
  return `${safeFolder}/${safeScope}/${Date.now()}-${rand}-${safeFile}`;
}

export class LocalStorageProvider implements StorageProvider {
  readonly kind = 'local' as const;
  private readonly rootDir: string;

  constructor(
    rootDir = process.env.LOCAL_STORAGE_DIR?.trim() || path.join(process.cwd(), '.local-storage'),
  ) {
    this.rootDir = path.resolve(/*turbopackIgnore: true*/ rootDir);
  }

  private resolveSafePath(key: string): string {
    const cleanRelative = key
      .split('/')
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join(path.sep);
    const resolved = path.resolve(/*turbopackIgnore: true*/ this.rootDir, cleanRelative);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new AppError(400, 'BAD_REQUEST', 'Invalid storage key');
    }
    return resolved;
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const target = this.resolveSafePath(params.key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, params.body);
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const target = this.resolveSafePath(key);
    try {
      return await fs.readFile(target);
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'Stored file not found');
    }
  }

  async headObject(key: string): Promise<{ sizeBytes: number } | null> {
    const target = this.resolveSafePath(key);
    try {
      const stat = await fs.stat(target);
      return { sizeBytes: stat.size };
    } catch {
      return null;
    }
  }

  async getSignedDownloadUrl(): Promise<string | null> {
    return null;
  }

  async getSignedUploadUrl(): Promise<string | null> {
    return null;
  }
}

export class BackblazeB2StorageProvider implements StorageProvider {
  readonly kind = 'b2' as const;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: {
    endpoint: string;
    region: string;
    bucket: string;
    keyId: string;
    applicationKey: string;
  }) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.keyId,
        secretAccessKey: config.applicationKey,
      },
    });
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
    if (!res.Body) {
      throw new AppError(404, 'NOT_FOUND', 'Stored file not found');
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async headObject(key: string): Promise<{ sizeBytes: number } | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      return { sizeBytes: Number(res.ContentLength ?? 0) };
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
        ?.httpStatusCode;
      if (status === 404) {
        return null;
      }
      throw error;
    }
  }

  async getSignedDownloadUrl(key: string, expiresSeconds = 300): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: expiresSeconds },
    );
  }

  async getSignedUploadUrl(params: {
    key: string;
    contentType: string;
    expiresSeconds?: number;
  }): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        ContentType: params.contentType,
      }),
      { expiresIn: params.expiresSeconds ?? 300 },
    );
  }
}

export function getStorageProvider(): StorageProvider {
  const endpoint = process.env.B2_ENDPOINT?.trim();
  const region = process.env.B2_REGION?.trim();
  const bucket = process.env.B2_BUCKET?.trim();
  const keyId = process.env.B2_KEY_ID?.trim();
  const applicationKey = process.env.B2_APPLICATION_KEY?.trim();

  if (endpoint && region && bucket && keyId && applicationKey) {
    return new BackblazeB2StorageProvider({
      endpoint,
      region,
      bucket,
      keyId,
      applicationKey,
    });
  }

  return new LocalStorageProvider();
}
