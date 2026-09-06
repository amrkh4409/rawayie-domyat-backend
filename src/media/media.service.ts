// media/media.service.ts
//
// Upload, list, and delete media assets (plan M4). Security pipeline (§4.6):
//
//   1. file-type sniffs magic bytes → rejects anything not in ALLOWED_MIMES
//      (a renamed .exe with "image/png" header is caught here).
//   2. sharp re-encodes to webp — strips EXIF/GPS metadata and any
//      malformed/malicious payload smuggled in metadata fields, normalizes
//      orientation, and caps dimensions at 2000px.
//   3. StorageService.upload() writes the processed buffer — MediaService
//      has no idea if this is local disk or S3.
//   4. Prisma Media row is created AFTER a successful storage write, so
//      orphaned DB rows are impossible.
//
// On delete the DB row goes first (cascade-safe), then the storage key is
// cleaned up — if the storage call fails the row is already gone but the
// file lingers, which is the safer failure mode (the orphan can be swept
// by a cron job rather than a missing row blocking a delete).

import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { UnsupportedMediaTypeException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  STORAGE_SERVICE,
  type StorageService,
} from './storage/storage.interface';
import { MediaResponseDto } from './dto/media-response.dto';
import { fileTypeFromBuffer } from 'file-type';
import { createId } from '@paralleldrive/cuid2';
import sharp from 'sharp';

/** Only these MIME types pass validation — checked against magic bytes. */
const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {}

  /**
   * POST /media — authenticated user uploads an image.
   *
   * Pipeline:
   *   1. Sniff real MIME from magic bytes (untrusted client mimetype ignored).
   *   2. Reject if not in ALLOWED_MIMES.
   *   3. Re-encode through sharp → webp, stripping EXIF/metadata, capping
   *      at 2000px wide, auto-orienting.
   *   4. Upload processed buffer via StorageService.
   *   5. Persist Media row.
   */
  async upload(
    file: Express.Multer.File,
    uploadedById: string,
    alt?: string,
  ): Promise<MediaResponseDto> {
    // ── 1. Verify REAL file type from magic bytes ──────────────────────
    const detected = await fileTypeFromBuffer(file.buffer);
    if (
      !detected ||
      !ALLOWED_MIMES.includes(detected.mime as (typeof ALLOWED_MIMES)[number])
    ) {
      throw new UnsupportedMediaTypeException(
        `Unsupported file type${detected ? `: ${detected.mime}` : ''}`,
      );
    }

    // ── 2. Re-encode through sharp ────────────────────────────────────
    // .rotate() auto-orients then strips orientation EXIF.
    // .resize() caps absurdly large uploads at 2000px.
    // .webp() normalizes everything to a consistent, modern format.
    const image = sharp(file.buffer).rotate();
    const metadata = await image.metadata();
    const processedBuffer = await image
      .resize({ width: 2000, withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();

    // ── 3. Upload via abstraction ─────────────────────────────────────
    const storageKey = `${createId()}.webp`;
    const { url } = await this.storage.upload(
      processedBuffer,
      storageKey,
      'image/webp',
    );

    // ── 4. Persist Media row ──────────────────────────────────────────
    const row = await this.prisma.media.create({
      data: {
        url,
        storageKey,
        mimeType: 'image/webp',
        size: processedBuffer.length,
        width: metadata.width ?? null,
        height: metadata.height ?? null,
        alt: alt ?? null,
        uploadedById,
      },
      include: { uploadedBy: { select: { name: true } } },
    });

    this.logger.log(`Uploaded ${storageKey} by ${uploadedById}`);
    return this.toDto(row);
  }

  /**
   * GET /media/:id — authenticated user retrieves a single media record.
   */
  async findOne(id: string): Promise<MediaResponseDto> {
    const row = await this.prisma.media.findUnique({
      where: { id },
      include: { uploadedBy: { select: { name: true } } },
    });
    if (!row) {
      throw new NotFoundException('Media not found');
    }
    return this.toDto(row);
  }

  /**
   * GET /media ? paginated list of ALL media (public for now; tighten later).
   */
  async findAll(
    page = 1,
    limit = 20,
  ): Promise<{ data: MediaResponseDto[]; meta: PaginationMeta }> {
    return this.paginate({}, page, limit);
  }

  /**
   * GET /media/mine ? paginated list of the authenticated user's OWN uploads,
   * newest first. Mirrors the GET /articles/mine convention so the author
   * studio can show "my uploaded images" without leaking other users' media
   * (the public GET /media returns everything).
   */
  async findMine(
    uploadedById: string,
    page = 1,
    limit = 20,
  ): Promise<{ data: MediaResponseDto[]; meta: PaginationMeta }> {
    return this.paginate({ uploadedById }, page, limit);
  }

  /**
   * DELETE /media/:id — removes the DB row and the storage object.
   * Only the uploader or an ADMIN+ may delete (enforced by controller guard).
   *
   * Article.coverImageId has onDelete: SetNull (schema.prisma), so any
   * article using this image as its cover gets coverImageId nulled out
   * automatically — no orphan, no extra check needed here. If editors
   * start accidentally breaking cover images we can add a "this image is
   * in use by N articles" warning to the response, but for now the cascade
   * is the simplest correct default (plan §M4).
   */
  async remove(id: string): Promise<void> {
    const row = await this.prisma.media.findUnique({
      where: { id },
      select: { storageKey: true },
    });
    if (!row) {
      throw new NotFoundException('Media not found');
    }

    await this.prisma.media.delete({ where: { id } });
    await this.storage.delete(row.storageKey).catch((err) => {
      this.logger.warn(`Storage delete failed for ${row.storageKey}: ${err}`);
    });
  }

  // ── helpers ──────────────────────────────────────────────────────────

  /**
   * Shared pagination for the media list endpoints. Runs the query + count
   * in one transaction so page metadata always matches the returned rows.
   * Uses the interactive transaction form so PrismaPromise typing works.
   */
  private async paginate(
    where: Record<string, unknown>,
    page = 1,
    limit = 20,
  ): Promise<{ data: MediaResponseDto[]; meta: PaginationMeta }> {
    const skip = (page - 1) * limit;
    const [rows, total] = await this.prisma.$transaction(async (tx) => {
      const data = await tx.media.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { uploadedBy: { select: { name: true } } },
      });
      const count = await tx.media.count({ where });
      return [data, count] as const;
    });

    return {
      data: rows.map((r) => this.toDto(r)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  private toDto(row: {
    id: string;
    url: string;
    mimeType: string;
    size: number;
    width: number | null;
    height: number | null;
    alt: string | null;
    uploadedBy: { name: string };
    createdAt: Date;
  }): MediaResponseDto {
    return {
      id: row.id,
      url: row.url,
      mimetype: row.mimeType,
      size: row.size,
      width: row.width ?? undefined,
      height: row.height ?? undefined,
      alt: row.alt ?? undefined,
      uploadedByName: row.uploadedBy.name,
      createdAt: row.createdAt,
    };
  }
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
