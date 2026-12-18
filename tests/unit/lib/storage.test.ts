import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  LocalStorageProvider,
  MAX_GENERAL_ASSET_BYTES,
  MAX_VIDEO_ASSET_BYTES,
  buildSafeObjectKey,
  validateClientAssetMetadata,
  validateClientAssetUpload,
  validateProofUpload,
} from '@/lib/storage';
import { AppError } from '@/lib/api-error';

describe('lib/storage', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('validates allowlisted MIME types and magic bytes', () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    const pdfBuf = Buffer.from('%PDF-1.7\n...');
    const webpBuf = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(() => validateProofUpload(pngBuf, 'image/png')).not.toThrow();
    expect(() => validateProofUpload(jpgBuf, 'image/jpeg')).not.toThrow();
    expect(() => validateProofUpload(pdfBuf, 'application/pdf')).not.toThrow();
    expect(() => validateProofUpload(webpBuf, 'image/webp')).not.toThrow();

    // Spoofed executable pretending to be PNG
    const exeBuf = Buffer.from('MZ\x90\x00spoofed');
    expect(() => validateProofUpload(exeBuf, 'image/png')).toThrowError(AppError);

    // Disallowed MIME
    expect(() => validateProofUpload(Buffer.from('<html>'), 'text/html')).toThrowError(AppError);
  });

  it('rejects files larger than 10 MB', () => {
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1, 0x25);
    oversized.write('%PDF-1.', 0, 'ascii');
    expect(() => validateProofUpload(oversized, 'application/pdf')).toThrowError(AppError);
  });

  it('builds safe traversal-free object keys and stores/retrieves files locally', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'bmx-storage-'));
    tempDirs.push(tmpRoot);

    const key = buildSafeObjectKey('payment-proofs', 'client-123', '../../evil receipt.png');
    expect(key).not.toContain('..');
    expect(key.startsWith('payment-proofs/client-123/')).toBe(true);

    const provider = new LocalStorageProvider(tmpRoot);
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
    await provider.putObject({ key, body: pngBuf, contentType: 'image/png' });

    const downloaded = await provider.getObjectBuffer(key);
    expect(downloaded.equals(pngBuf)).toBe(true);

    const head = await provider.headObject(key);
    expect(head).toEqual({ sizeBytes: pngBuf.length });
    expect(await provider.headObject('brand_assets/c1/missing.png')).toBeNull();
  });

  it('validates client asset metadata limits for B2 500 MB video vs 50 MB assets & local fallback', () => {
    expect(() =>
      validateClientAssetMetadata({
        filename: 'reel-cut.mp4',
        mimeType: 'video/mp4',
        sizeBytes: MAX_VIDEO_ASSET_BYTES,
        storageKind: 'b2',
      }),
    ).not.toThrow();

    expect(() =>
      validateClientAssetMetadata({
        filename: 'reel-cut.mp4',
        mimeType: 'video/mp4',
        sizeBytes: MAX_VIDEO_ASSET_BYTES + 1,
        storageKind: 'b2',
      }),
    ).toThrowError(AppError);

    expect(() =>
      validateClientAssetMetadata({
        filename: 'poster-pack.zip',
        mimeType: 'application/zip',
        sizeBytes: MAX_GENERAL_ASSET_BYTES + 1,
        storageKind: 'b2',
      }),
    ).toThrowError(AppError);

    expect(() =>
      validateClientAssetMetadata({
        filename: 'huge-local-video.mp4',
        mimeType: 'video/mp4',
        sizeBytes: MAX_GENERAL_ASSET_BYTES + 1,
        storageKind: 'local',
      }),
    ).toThrowError(AppError);
  });

  it('validates MP4, WebM, and ZIP magic bytes for client asset uploads', () => {
    const mp4Buf = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webmBuf = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const zipBuf = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

    expect(validateClientAssetUpload(mp4Buf, 'video/mp4')).toBe('video/mp4');
    expect(validateClientAssetUpload(webmBuf, 'video/webm')).toBe('video/webm');
    expect(validateClientAssetUpload(zipBuf, 'application/zip')).toBe('application/zip');

    expect(() =>
      validateClientAssetUpload(Buffer.from('not-a-video'), 'video/mp4'),
    ).toThrowError(AppError);
    expect(() =>
      validateClientAssetUpload(zipBuf, 'application/x-msdownload'),
    ).toThrowError(AppError);
  });
});
