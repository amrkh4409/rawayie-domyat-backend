// transport/transport.service.spec.ts

import { Test, TestingModule } from '@nestjs/testing';
import { TransportService } from './transport.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  Locale,
  PlaceStatus,
  TransportType,
  RouteStopType,
} from 'generated/prisma/client';
import { NotFoundException } from '@nestjs/common';

describe('TransportService', () => {
  let service: TransportService;

  const mockOrigin = {
    id: 'hub-origin-1',
    slug: 'damietta-railway-station',
    latitude: 31.4172,
    longitude: 31.8142,
    category: { icon: 'train', color: '#2563eb' },
    translations: [
      { locale: Locale.AR, name: 'محطة قطار دمياط' },
      { locale: Locale.EN, name: 'Damietta Railway Station' },
    ],
  };

  const mockDestination = {
    id: 'hub-destination-1',
    slug: 'ras-el-bar-central-terminal',
    latitude: 31.5031,
    longitude: 31.8285,
    category: { icon: 'bus', color: '#2563eb' },
    translations: [
      { locale: Locale.AR, name: 'موقف رأس البر العمومي' },
      { locale: Locale.EN, name: 'Ras El Bar Central Terminal' },
    ],
  };

  const mockRouteRow = {
    id: 'route-1',
    slug: 'damietta-to-ras-el-bar-bus',
    transportType: TransportType.BUS,
    status: PlaceStatus.PUBLISHED,
    originPlaceId: 'hub-origin-1',
    destinationPlaceId: 'hub-destination-1',
    geometry: {
      type: 'LineString',
      coordinates: [
        [31.8142, 31.4172],
        [31.8214, 31.4450],
        [31.8285, 31.5031],
      ],
    },
    distanceKm: 15.2,
    durationMinutes: 30,
    fare: 10.0,
    currency: 'EGP',
    color: '#2563eb',
    createdById: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    translations: [
      {
        id: 'trans-1',
        routeId: 'route-1',
        locale: Locale.AR,
        name: 'دمياط - رأس البر',
        description: 'خط الحافلات المباشر بين محطة دمياط ورأس البر',
        scheduleInfo: 'كل 15 دقيقة',
        via: 'طريق الميناء السريع',
      },
      {
        id: 'trans-2',
        routeId: 'route-1',
        locale: Locale.EN,
        name: 'Damietta - Ras El Bar',
        description: 'Direct coach service between Damietta and Ras El Bar',
        scheduleInfo: 'Every 15 minutes',
        via: 'Via Port Expressway',
      },
    ],
    originPlace: mockOrigin,
    destinationPlace: mockDestination,
    stops: [
      {
        id: 'stop-1',
        routeId: 'route-1',
        placeId: 'hub-origin-1',
        sequence: 1,
        stopType: RouteStopType.ORIGIN,
        timeFromStartMinutes: 0,
        fareFromOrigin: 0,
        notes: null,
        place: mockOrigin,
      },
      {
        id: 'stop-2',
        routeId: 'route-1',
        placeId: 'hub-destination-1',
        sequence: 2,
        stopType: RouteStopType.DESTINATION,
        timeFromStartMinutes: 30,
        fareFromOrigin: 10,
        notes: null,
        place: mockDestination,
      },
    ],
  };

  const mockPrisma = {
    transportRoute: {
      findMany: jest.fn().mockResolvedValue([mockRouteRow]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockImplementation(({ where }) => {
        if (where?.OR?.some((cond: any) => cond.slug === 'damietta-to-ras-el-bar-bus' || cond.id === 'route-1')) {
          return Promise.resolve(mockRouteRow);
        }
        return Promise.resolve(null);
      }),
      findUnique: jest.fn().mockImplementation(({ where }) => {
        if (where?.id === 'route-1') return Promise.resolve(mockRouteRow);
        return Promise.resolve(null);
      }),
      create: jest.fn().mockResolvedValue(mockRouteRow),
      update: jest.fn().mockResolvedValue(mockRouteRow),
    },
    place: {
      findFirst: jest.fn().mockImplementation(({ where }) => {
        if (where?.OR?.some((cond: any) => cond.id === 'hub-origin-1' || cond.slug === 'damietta-railway-station')) return Promise.resolve(mockOrigin);
        if (where?.OR?.some((cond: any) => cond.id === 'hub-destination-1' || cond.slug === 'ras-el-bar-central-terminal')) return Promise.resolve(mockDestination);
        return Promise.resolve(null);
      }),
      findUnique: jest.fn().mockImplementation(({ where }) => {
        if (where?.id === 'hub-origin-1') return Promise.resolve(mockOrigin);
        if (where?.id === 'hub-destination-1') return Promise.resolve(mockDestination);
        return Promise.resolve(null);
      }),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransportService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<TransportService>(TransportService);
    jest.clearAllMocks();
  });

  it('should list published routes with resolved Arabic translations', async () => {
    mockPrisma.transportRoute.findMany.mockResolvedValue([mockRouteRow]);
    mockPrisma.transportRoute.count.mockResolvedValue(1);

    const result = await service.list({}, Locale.AR);

    expect(result.data).toHaveLength(1);
    expect(result.data[0].name).toBe('دمياط - رأس البر');
    expect(result.data[0].transportType).toBe(TransportType.BUS);
    expect(result.data[0].origin.name).toBe('محطة قطار دمياط');
    expect(result.data[0].destination.name).toBe('موقف رأس البر العمومي');
    expect(result.meta.total).toBe(1);
  });

  it('should return full route details with LineString geometry and ordered stops', async () => {
    mockPrisma.transportRoute.findFirst.mockResolvedValue(mockRouteRow);

    const result = await service.findBySlugOrId('damietta-to-ras-el-bar-bus', Locale.EN);

    expect(result.slug).toBe('damietta-to-ras-el-bar-bus');
    expect(result.name).toBe('Damietta - Ras El Bar');
    expect(result.geometry.type).toBe('LineString');
    expect(result.geometry.coordinates).toHaveLength(3);
    expect(result.stops).toHaveLength(2);
    expect(result.stops[0].sequence).toBe(1);
    expect(result.stops[1].sequence).toBe(2);
  });

  it('should throw NotFoundException for non-existing route', async () => {
    mockPrisma.transportRoute.findFirst.mockResolvedValue(null);

    await expect(service.findBySlugOrId('non-existent', Locale.AR)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('should find routes grouped by hub (departures, arrivals, transits)', async () => {
    mockPrisma.place.findUnique.mockResolvedValue(mockOrigin);
    mockPrisma.transportRoute.findMany.mockResolvedValue([mockRouteRow]);

    const result = await service.findRoutesByHub('hub-origin-1', Locale.AR);

    expect(result.hub.id).toBe('hub-origin-1');
    expect(result.departures).toHaveLength(1);
    expect(result.arrivals).toHaveLength(0);
    expect(result.transits).toHaveLength(0);
  });
});
