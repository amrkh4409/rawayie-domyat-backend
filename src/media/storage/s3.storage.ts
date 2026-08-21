// media/storage/s3.storage.ts
//
// S3-compatible storage provider. Uses AWS SDK v3 modular packages:
//   @aws-sdk/client-s3            — PutObject, DeleteObject
//   @aws-sdk/s3-request-presigner — getSignedUrl (not exposed through the
//                                    StorageService interface; available if
//                                    a future endpoint needs direct signing)
//
// All credentials are read from the `storage.s3.*` config namespace
// (config/configuration.ts → storageConfig). Works with AWS S3, Cloudflare
// R2, DigitalOcean Spaces, MinIO, or any S3-compatible endpoint.

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import type { StorageService, UploadResult } from './storage.interface';

@Injectable()
export class S3StorageService implements StorageService {
  private readonly logger = new Logger(S3StorageService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor(private readonly config: ConfigService) {
    this.bucket = this.config.getOrThrow<string>('storage.s3.bucket');
    const region = this.config.get<string>('storage.s3.region') ?? 'auto';
    const endpoint = this.config.get<string>('storage.s3.endpoint');

    this.publicUrl =
      this.config.get<string>('storage.s3.publicUrl') ??
      `https://${this.bucket}.s3.${region}.amazonaws.com`;

    this.s3 = new S3Client({
      region,
      endpoint,
      // Non-AWS S3-compatible endpoints (MinIO, R2 Workers, etc.) often
      // require path-style addressing (`bucket/key` in the URL path) instead
      // of virtual-hosted (`bucket.s3.region.amazonaws.com/key`). When an
      // explicit endpoint is set we assume it's not standard AWS and flip
      // this on — standard AWS ignores it harmlessly.
      forcePathStyle: !!endpoint,
      credentials: {
        accessKeyId: this.config.getOrThrow<string>('storage.s3.accessKeyId'),
        secretAccessKey: this.config.getOrThrow<string>(
          'storage.s3.secretAccessKey',
        ),
      },
    });

    this.logger.log(`S3StorageService initialised — bucket: ${this.bucket}`);
  }

  async upload(
    buffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<UploadResult> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: filename,
        Body: buffer,
        ContentType: mimeType,
      }),
    );

    const url = `${this.publicUrl}/${filename}`;

    this.logger.debug(`Uploaded ${filename} (${buffer.length} bytes) to S3`);

    return { storageKey: filename, url };
  }

  async delete(storageKey: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );
    this.logger.debug(`Deleted ${storageKey} from S3`);
  }
}
