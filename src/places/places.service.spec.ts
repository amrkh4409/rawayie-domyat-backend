// places/places.service.spec.ts

import { Test, TestingModule } from '@nestjs/testing';
import { PlacesService } from './places.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  Locale,
  PlaceMediaType,
  PlaceMediaProvider,
  PlaceStatus,
} from 'generated/prisma/client';

describe('PlacesService', () => {
  let service: PlacesService;

  const mockPlaceRow = {
    id: 'cmfx0plc00010000000000001',
    slug: 'ras-el-bar-lighthouse',
    status: PlaceStatus.PUBLISHED,
    latitude: 31.5152,
    longitude: 31.8364,
    phone: '0572520000',
    email: null,
    website: null,
    facebook: null,
    instagram: null,
    googleMapsUrl: 'https://maps.google.com/?q=31.5152,31.8364',
    openingHours: {
      saturday: { open: '08:00', close: '22:00', closed: false },
    },
    isFeatured: true,
    isVerified: true,
    viewCount: 42,
    categoryId: 'cmfx0cat00010000000000001',
    coverImageId: null,
    createdById: 'cmfx0usr00010000000000001',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    category: {
      id: 'cmfx0cat00010000000000001',
      slug: 'tourism',
      icon: 'landmark',
      color: '#0EA5E9',
      translations: [
        {
          id: 'trans-cat-ar',
          locale: Locale.AR,
          name: 'سياحة ومعالم',
          description: null,
        },
      ],
    },
    coverImage: null,
    translations: [
      {
        id: 'trans-plc-ar',
        placeId: 'cmfx0plc00010000000000001',
        locale: Locale.AR,
        name: 'منارة رأس البر',
        shortDescription:
          'منارة تاريخية عند نقطة التقاء النيل بالبحر المتوسط (اللسان)',
        description:
          'منارة رأس البر الشهيرة تقع عند منطقة اللسان بمدينة رأس البر...',
        address: 'منطقة اللسان، رأس البر، دمياط',
        extraInfo: { ticketPrice: 'مجاني' },
      },
      {
        id: 'trans-plc-en',
        placeId: 'cmfx0plc00010000000000001',
        locale: Locale.EN,
        name: 'Ras El Bar Lighthouse',
        shortDescription:
          'Historic lighthouse where the Nile meets the Mediterranean',
        description: 'The famous Ras El Bar Lighthouse at El Lessan...',
        address: 'El Lessan, Ras El Bar, Damietta',
        extraInfo: { ticketPrice: 'Free' },
      },
    ],
    media: [
      {
        id: 'media-1',
        placeId: 'cmfx0plc00010000000000001',
        type: PlaceMediaType.IMAGE,
        provider: PlaceMediaProvider.UPLOAD,
        url: 'https://cdn.example.com/lighthouse.webp',
        thumbnailUrl: null,
        title: 'منظر المنارة',
        caption: null,
        sortOrder: 0,
        metadata: null,
      },
      {
        id: 'media-2',
        placeId: 'cmfx0plc00010000000000001',
        type: PlaceMediaType.VIDEO,
        provider: PlaceMediaProvider.YOUTUBE,
        url: 'https://youtube.com/watch?v=sample',
        thumbnailUrl: 'https://img.youtube.com/vi/sample/hqdefault.jpg',
        title: 'جولة بالفيديو',
        caption: null,
        sortOrder: 1,
        metadata: { youtubeId: 'sample' },
      },
    ],
  };

  const prismaMock = {
    place: {
      findMany: jest.fn().mockResolvedValue([mockPlaceRow]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue(mockPlaceRow),
      findUnique: jest.fn().mockResolvedValue(mockPlaceRow),
      create: jest.fn().mockResolvedValue(mockPlaceRow),
      update: jest.fn().mockResolvedValue(mockPlaceRow),
    },
    placeCategory: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'cmfx0cat00010000000000001' }),
    },
    placeMedia: {
      create: jest.fn(),
      delete: jest.fn(),
      updateMany: jest.fn(),
      findFirst: jest.fn(),
    },
    $transaction: jest.fn((cb) => cb(prismaMock)),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlacesService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<PlacesService>(PlacesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return paginated places resolved to AR locale', async () => {
    prismaMock.place.findMany.mockResolvedValue([mockPlaceRow]);
    prismaMock.place.count.mockResolvedValue(1);

    const result = await service.list({}, Locale.AR);

    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe('منارة رأس البر');
    expect(result.data[0].mediaCount).toEqual({ images: 1, videos: 1 });
    expect(result.data[0].category.name).toBe('سياحة ومعالم');
  });

  it('should return place detail with full media array', async () => {
    prismaMock.place.findFirst.mockResolvedValue(mockPlaceRow);
    prismaMock.place.update.mockResolvedValue(mockPlaceRow);

    const result = await service.findBySlug('ras-el-bar-lighthouse', Locale.AR);

    expect(result.slug).toBe('ras-el-bar-lighthouse');
    expect(result.name).toBe('منارة رأس البر');
    expect(result.description).toContain('منارة رأس البر الشهيرة');
    expect(result.media).toHaveLength(2);
    expect(result.media[0].type).toBe(PlaceMediaType.IMAGE);
    expect(result.media[1].type).toBe(PlaceMediaType.VIDEO);
  });
});
