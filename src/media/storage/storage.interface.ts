// media/storage/storage.interface.ts
//
// Abstraction boundary from plan §3. MediaService depends only on this
// interface, never on LocalStorageService / S3StorageService directly,
// so switching providers is a one-line change in media.module.ts.

export interface UploadResult {
  storageKey: string;
  url: string;
}

export interface StorageService {
  upload(
    buffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<UploadResult>;
  delete(storageKey: string): Promise<void>;
}

export const STORAGE_SERVICE = Symbol('STORAGE_SERVICE');
