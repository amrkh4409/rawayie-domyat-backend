// place-categories/place-categories.service.spec.ts

import { Test, TestingModule } from '@nestjs/testing';
import {
  PlaceCategoriesService,
  PlaceCategoryFlatView,
} from './place-categories.service';
import { PrismaService } from '../prisma/prisma.service';
import { Locale } from 'generated/prisma/client';

describe('PlaceCategoriesService', () => {
  let service: PlaceCategoriesService;

  const mockCategoryRow = {
    id: 'cmfx0cat00010000000000001',
    slug: 'hospitals',
    icon: 'hospital',
    color: '#E11D48',
    parentId: null,
    order: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    translations: [
      {
        id: 'trans-ar-1',
        categoryId: 'cmfx0cat00010000000000001',
        locale: Locale.AR,
        name: 'مستشفيات وعيادات',
        description: 'المراكز الطبية والمستشفيات في دمياط',
      },
      {
        id: 'trans-en-1',
        categoryId: 'cmfx0cat00010000000000001',
        locale: Locale.EN,
        name: 'Hospitals & Clinics',
        description: 'Medical centers in Damietta',
      },
    ],
    _count: {
      places: 5,
    },
  };

  const prismaMock = {
    placeCategory: {
      findMany: jest.fn().mockResolvedValue([mockCategoryRow]),
      count: jest.fn().mockResolvedValue(1),
      findUnique: jest.fn().mockResolvedValue(mockCategoryRow),
      create: jest.fn().mockResolvedValue(mockCategoryRow),
      update: jest.fn().mockResolvedValue(mockCategoryRow),
      delete: jest.fn().mockResolvedValue(mockCategoryRow),
    },
    $transaction: jest.fn((cb) => cb(prismaMock)),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlaceCategoriesService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<PlaceCategoriesService>(PlaceCategoriesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should list categories resolved to AR locale', async () => {
    prismaMock.placeCategory.findMany.mockResolvedValue([mockCategoryRow]);
    prismaMock.placeCategory.count.mockResolvedValue(1);

    const result = await service.list({}, Locale.AR);

    const flatItem = result.data[0] as PlaceCategoryFlatView;
    expect(result.data).toHaveLength(1);
    expect(flatItem.name).toBe('مستشفيات وعيادات');
    expect(flatItem.placeCount).toBe(5);
    expect(result.meta.total).toBe(1);
  });

  it('should list categories resolved to EN locale', async () => {
    prismaMock.placeCategory.findMany.mockResolvedValue([mockCategoryRow]);
    prismaMock.placeCategory.count.mockResolvedValue(1);

    const result = await service.list({}, Locale.EN);

    const flatItem = result.data[0] as PlaceCategoryFlatView;
    expect(flatItem.name).toBe('Hospitals & Clinics');
  });

  it('should return admin view with all translations when locale is "all"', async () => {
    prismaMock.placeCategory.findMany.mockResolvedValue([mockCategoryRow]);
    prismaMock.placeCategory.count.mockResolvedValue(1);

    const result = await service.list({}, 'all');

    const adminItem = result.data[0] as any;
    expect(adminItem.translations).toBeDefined();
    expect(adminItem.translations).toHaveLength(2);
    expect(adminItem.isComplete).toBe(true);
  });

  it('should find single category by slug', async () => {
    prismaMock.placeCategory.findUnique.mockResolvedValue(mockCategoryRow);

    const result = (await service.findBySlug('hospitals', Locale.AR)) as PlaceCategoryFlatView;

    expect(result.slug).toBe('hospitals');
    expect(result.name).toBe('مستشفيات وعيادات');
  });
});
