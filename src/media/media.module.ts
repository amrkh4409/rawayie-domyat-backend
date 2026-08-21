// media/media.module.ts
//
// Feature module for /media (plan M4). The STORAGE_SERVICE token is wired
// via a factory that reads `storage.provider` from the config namespace —
// only the chosen provider is instantiated; the other is never constructed.
// Set STORAGE_PROVIDER=s3 in the environment to use S3StorageService.

import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { LocalStorageService } from './storage/local.storage';
import { S3StorageService } from './storage/s3.storage';
import { STORAGE_SERVICE } from './storage/storage.interface';

const storageProvider = {
  provide: STORAGE_SERVICE,
  useFactory: (config: ConfigService) =>
    config.get('storage.provider') === 's3'
      ? new S3StorageService(config)
      : new LocalStorageService(config),
  inject: [ConfigService],
};

@Module({
  controllers: [MediaController],
  providers: [MediaService, storageProvider],
})
export class MediaModule {}
