// media/storage/local.storage.ts
//
// Writes uploads to <localUploadDir>/<storageKey> on disk, returns a URL
// built from publicBaseUrl + '/' + storageKey.  Both values come from the
// storage config namespace (config/configuration.ts → storageConfig).
//
// publicBaseUrl MUST be set for the URL to make sense over HTTP — e.g.
// http://localhost:3000/uploads in dev, or your CDN origin in prod.  If it
// is missing the constructor logs a warning so the issue is caught at boot
// rather than on the first upload.

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { StorageService, UploadResult } from './storage.interface';

@Injectable()
export class LocalStorageService implements StorageService {
  private readonly logger = new Logger(LocalStorageService.name);
  private readonly uploadDir: string;
  private readonly publicBaseUrl: string;

  constructor(private readonly config: ConfigService) {
    this.uploadDir =
      this.config.get<string>('storage.localUploadDir') ?? 'uploads';
    this.publicBaseUrl = this.config.getOrThrow<string>(
      'storage.publicBaseUrl',
    );

    this.logger.log(
      `LocalStorageService — dir: ${this.uploadDir}, url: ${this.publicBaseUrl}`,
    );
  }

  async upload(
    buffer: Buffer,
    filename: string,
    _mimeType: string,
  ): Promise<UploadResult> {
    const filePath = path.join(this.uploadDir, filename);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);

    this.logger.debug(`Stored ${filename} (${buffer.length} bytes)`);

    return {
      storageKey: filename,
      url: `${this.publicBaseUrl}/${filename}`,
    };
  }

  async delete(storageKey: string): Promise<void> {
    const filePath = path.join(this.uploadDir, storageKey);
    try {
      await fs.unlink(filePath);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }
}
