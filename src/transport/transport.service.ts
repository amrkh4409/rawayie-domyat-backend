// transport/transport.service.ts

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Locale, PlaceStatus, TransportType, RouteStopType } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  LOCALE_ALL,
  SUPPORTED_LOCALES,
  type ResolvedLocale,
} from '../common/i18n/locale.constants';
import { ensureUniqueSlug, slugify } from '../common/utils/slugify';
import { CreateTransportRouteDto } from './dto/create-transport-route.dto';
import { UpdateTransportRouteDto } from './dto/update-transport-route.dto';
import { QueryTransportRoutesDto } from './dto/query-transport-routes.dto';
import { RouteStopInputDto } from './dto/route-stop.dto';

const ROUTE_INCLUDE = {
  translations: true,
  originPlace: {
    include: {
      translations: true,
      category: { include: { translations: true } },
    },
  },
  destinationPlace: {
    include: {
      translations: true,
      category: { include: { translations: true } },
    },
  },
  stops: {
    orderBy: {
      sequence: 'asc' as const,
    },
    include: {
      place: {
        include: {
          translations: true,
          category: { include: { translations: true } },
        },
      },
    },
  },
} as const;

type RouteRow = Prisma.TransportRouteGetPayload<{
  include: typeof ROUTE_INCLUDE;
}>;

export interface PlacePointSummary {
  id: string;
  slug: string;
  name: string;
  latitude: number;
  longitude: number;
  categoryIcon?: string;
  categoryColor?: string | null;
}

export interface RouteStopView {
  id: string;
  sequence: number;
  stopType: RouteStopType;
  timeFromStartMinutes: number | null;
  fareFromOrigin: number | null;
  notes: string | null;
  place: PlacePointSummary;
}

export interface TransportRouteFlatView {
  id: string;
  slug: string;
  transportType: TransportType;
  status: PlaceStatus;
  name: string;
  description: string | null;
  scheduleInfo: string | null;
  via: string | null;
  distanceKm: number | null;
  durationMinutes: number | null;
  fare: number | null;
  currency: string;
  color: string | null;
  origin: PlacePointSummary;
  destination: PlacePointSummary;
  stopsCount: number;
  isFallbackLocale: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TransportRouteDetailView extends TransportRouteFlatView {
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  stops: RouteStopView[];
}

export interface HubRoutesGroupView {
  hub: PlacePointSummary;
  departures: TransportRouteFlatView[];
  arrivals: TransportRouteFlatView[];
  transits: TransportRouteFlatView[];
}

@Injectable()
export class TransportService {
  private readonly logger = new Logger(TransportService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * List transit routes with multi-criteria filtering and pagination.
   */
  async list(
    query: QueryTransportRoutesDto,
    locale: ResolvedLocale,
  ): Promise<{
    data: TransportRouteFlatView[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TransportRouteWhereInput = {
      deletedAt: null,
      status: PlaceStatus.PUBLISHED,
    };

    if (query.transportType) {
      where.transportType = query.transportType;
    }

    if (query.originId) {
      where.originPlaceId = query.originId;
    }

    if (query.destinationId) {
      where.destinationPlaceId = query.destinationId;
    }

    if (query.hubId) {
      where.OR = [
        { originPlaceId: query.hubId },
        { destinationPlaceId: query.hubId },
        { stops: { some: { placeId: query.hubId } } },
      ];
    }

    if (query.search?.trim()) {
      const s = query.search.trim();
      where.AND = [
        {
          OR: [
            { translations: { some: { name: { contains: s, mode: 'insensitive' } } } },
            { translations: { some: { via: { contains: s, mode: 'insensitive' } } } },
            { originPlace: { translations: { some: { name: { contains: s, mode: 'insensitive' } } } } },
            { destinationPlace: { translations: { some: { name: { contains: s, mode: 'insensitive' } } } } },
            { stops: { some: { place: { translations: { some: { name: { contains: s, mode: 'insensitive' } } } } } } },
          ],
        },
      ];
    }

    try {
      const [total, rows] = await Promise.all([
        this.prisma.transportRoute.count({ where }),
        this.prisma.transportRoute.findMany({
          where,
          include: ROUTE_INCLUDE,
          orderBy: [{ transportType: 'asc' }, { createdAt: 'desc' }],
          skip,
          take: limit,
        }),
      ]);

      return {
        data: rows.map((row) => this.toFlatView(row, locale)),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit) || 1,
        },
      };
    } catch (err) {
      this.logger.warn(`Transport routes unreachable from DB: ${(err as any)?.message}`);
      return {
        data: [],
        meta: {
          total: 0,
          page,
          limit,
          totalPages: 1,
        },
      };
    }
  }

  /**
   * Find single route by slug or CUID ID (including full geometry and ordered stops).
   */
  async findBySlugOrId(
    slugOrId: string,
    locale: ResolvedLocale,
  ): Promise<TransportRouteDetailView> {
    const row = await this.prisma.transportRoute.findFirst({
      where: {
        OR: [{ slug: slugOrId }, { id: slugOrId }],
        deletedAt: null,
      },
      include: ROUTE_INCLUDE,
    });

    if (!row) {
      throw new NotFoundException(`Transport route '${slugOrId}' not found`);
    }

    return this.toDetailView(row, locale);
  }

  /**
   * Find all transit routes connected to a given Transport Hub.
   */
  async findRoutesByHub(
    hubPlaceId: string,
    locale: ResolvedLocale,
  ): Promise<HubRoutesGroupView> {
    const hub = await this.prisma.place.findFirst({
      where: { OR: [{ id: hubPlaceId }, { slug: hubPlaceId }], deletedAt: null },
      include: {
        translations: true,
        category: { include: { translations: true } },
      },
    });

    if (!hub) {
      throw new NotFoundException(`Transport hub '${hubPlaceId}' not found`);
    }

    const routes = await this.prisma.transportRoute.findMany({
      where: {
        deletedAt: null,
        status: PlaceStatus.PUBLISHED,
        OR: [
          { originPlaceId: hub.id },
          { destinationPlaceId: hub.id },
          { stops: { some: { placeId: hub.id } } },
        ],
      },
      include: ROUTE_INCLUDE,
      orderBy: [{ transportType: 'asc' }, { createdAt: 'desc' }],
    });

    const departures: TransportRouteFlatView[] = [];
    const arrivals: TransportRouteFlatView[] = [];
    const transits: TransportRouteFlatView[] = [];

    for (const route of routes) {
      const flat = this.toFlatView(route, locale);
      if (route.originPlaceId === hub.id) {
        departures.push(flat);
      } else if (route.destinationPlaceId === hub.id) {
        arrivals.push(flat);
      } else {
        transits.push(flat);
      }
    }

    return {
      hub: this.toPlacePointSummary(hub, locale),
      departures,
      arrivals,
      transits,
    };
  }

  /**
   * Create a new transport route with translations, geometry, and optional stops (EDITOR+).
   */
  async create(
    dto: CreateTransportRouteDto,
    userId: string,
  ): Promise<TransportRouteDetailView> {
    // Validate origin and destination exist
    const [origin, destination] = await Promise.all([
      this.prisma.place.findUnique({ where: { id: dto.originPlaceId } }),
      this.prisma.place.findUnique({ where: { id: dto.destinationPlaceId } }),
    ]);

    if (!origin) {
      throw new BadRequestException(`Origin place '${dto.originPlaceId}' not found`);
    }
    if (!destination) {
      throw new BadRequestException(`Destination place '${dto.destinationPlaceId}' not found`);
    }

    // Generate unique slug
    let baseSlug = dto.slug;
    if (!baseSlug) {
      const enTrans = dto.translations.find((t) => t.locale === Locale.EN);
      const firstTrans = dto.translations[0];
      baseSlug = slugify(enTrans?.name || firstTrans?.name || 'route');
    }

    const slug = await ensureUniqueSlug(baseSlug, async (s) => {
      const existing = await this.prisma.transportRoute.findUnique({ where: { slug: s } });
      return Boolean(existing);
    });

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.transportRoute.create({
        data: {
          slug,
          transportType: dto.transportType,
          status: dto.status ?? PlaceStatus.PUBLISHED,
          originPlaceId: dto.originPlaceId,
          destinationPlaceId: dto.destinationPlaceId,
          geometry: dto.geometry as Prisma.InputJsonValue,
          distanceKm: dto.distanceKm,
          durationMinutes: dto.durationMinutes,
          fare: dto.fare,
          currency: dto.currency ?? 'EGP',
          color: dto.color,
          createdById: userId,
          translations: {
            createMany: {
              data: dto.translations.map((t) => ({
                locale: t.locale,
                name: t.name,
                description: t.description,
                scheduleInfo: t.scheduleInfo,
                via: t.via,
              })),
            },
          },
          stops: dto.stops?.length
            ? {
                createMany: {
                  data: dto.stops.map((s) => ({
                    placeId: s.placeId,
                    sequence: s.sequence,
                    stopType: s.stopType ?? RouteStopType.REGULAR,
                    timeFromStartMinutes: s.timeFromStartMinutes,
                    fareFromOrigin: s.fareFromOrigin,
                    notes: s.notes,
                  })),
                },
              }
            : undefined,
        },
        include: ROUTE_INCLUDE,
      });

      return created;
    }, {
      maxWait: 10000,
      timeout: 30000,
    });

    return this.toDetailView(row, Locale.AR);
  }

  /**
   * Update route metadata, translations, and geometry (EDITOR+).
   */
  async update(
    id: string,
    dto: UpdateTransportRouteDto,
  ): Promise<TransportRouteDetailView> {
    const existing = await this.prisma.transportRoute.findUnique({
      where: { id, deletedAt: null },
      include: { translations: true },
    });

    if (!existing) {
      throw new NotFoundException(`Transport route '${id}' not found`);
    }

    if (dto.slug && dto.slug !== existing.slug) {
      const slugClash = await this.prisma.transportRoute.findUnique({
        where: { slug: dto.slug },
      });
      if (slugClash) {
        throw new ConflictException(`Slug '${dto.slug}' already in use`);
      }
    }

    const row = await this.prisma.$transaction(async (tx) => {
      // Update translations if provided
      if (dto.translations?.length) {
        for (const t of dto.translations) {
          await tx.transportRouteTranslation.upsert({
            where: {
              routeId_locale: { routeId: id, locale: t.locale },
            },
            update: {
              name: t.name,
              description: t.description,
              scheduleInfo: t.scheduleInfo,
              via: t.via,
            },
            create: {
              routeId: id,
              locale: t.locale,
              name: t.name,
              description: t.description,
              scheduleInfo: t.scheduleInfo,
              via: t.via,
            },
          });
        }
      }

      // Update stops if provided
      if (dto.stops) {
        await tx.routeStop.deleteMany({ where: { routeId: id } });
        if (dto.stops.length) {
          await tx.routeStop.createMany({
            data: dto.stops.map((s) => ({
              routeId: id,
              placeId: s.placeId,
              sequence: s.sequence,
              stopType: s.stopType ?? RouteStopType.REGULAR,
              timeFromStartMinutes: s.timeFromStartMinutes,
              fareFromOrigin: s.fareFromOrigin,
              notes: s.notes,
            })),
          });
        }
      }

      const updated = await tx.transportRoute.update({
        where: { id },
        data: {
          slug: dto.slug,
          transportType: dto.transportType,
          status: dto.status,
          originPlaceId: dto.originPlaceId,
          destinationPlaceId: dto.destinationPlaceId,
          geometry: dto.geometry ? (dto.geometry as Prisma.InputJsonValue) : undefined,
          distanceKm: dto.distanceKm,
          durationMinutes: dto.durationMinutes,
          fare: dto.fare,
          currency: dto.currency,
          color: dto.color,
        },
        include: ROUTE_INCLUDE,
      });

      return updated;
    }, {
      maxWait: 10000,
      timeout: 30000,
    });

    return this.toDetailView(row, Locale.AR);
  }

  /**
   * Soft-delete a transport route (EDITOR+).
   */
  async remove(id: string): Promise<void> {
    const existing = await this.prisma.transportRoute.findUnique({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Transport route '${id}' not found`);
    }

    await this.prisma.transportRoute.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * Batch update / reorder stops for a route (EDITOR+).
   */
  async updateStops(
    routeId: string,
    stops: RouteStopInputDto[],
  ): Promise<RouteStopView[]> {
    const existing = await this.prisma.transportRoute.findUnique({
      where: { id: routeId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Transport route '${routeId}' not found`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.routeStop.deleteMany({ where: { routeId } });
      if (stops.length) {
        await tx.routeStop.createMany({
          data: stops.map((s) => ({
            routeId,
            placeId: s.placeId,
            sequence: s.sequence,
            stopType: s.stopType ?? RouteStopType.REGULAR,
            timeFromStartMinutes: s.timeFromStartMinutes,
            fareFromOrigin: s.fareFromOrigin,
            notes: s.notes,
          })),
        });
      }
    }, {
      maxWait: 10000,
      timeout: 30000,
    });

    const updatedStops = await this.prisma.routeStop.findMany({
      where: { routeId },
      orderBy: { sequence: 'asc' },
      include: {
        place: {
          include: {
            translations: true,
            category: { include: { translations: true } },
          },
        },
      },
    });

    return updatedStops.map((s) => ({
      id: s.id,
      sequence: s.sequence,
      stopType: s.stopType,
      timeFromStartMinutes: s.timeFromStartMinutes,
      fareFromOrigin: s.fareFromOrigin,
      notes: s.notes,
      place: this.toPlacePointSummary(s.place, Locale.AR),
    }));
  }

  // ──────────────────────────────────────────────
  // View Model Mappers
  // ──────────────────────────────────────────────

  private toFlatView(row: RouteRow, locale: ResolvedLocale): TransportRouteFlatView {
    const { translation, isFallback } = this.resolveTranslation(row.translations, locale);

    return {
      id: row.id,
      slug: row.slug,
      transportType: row.transportType,
      status: row.status,
      name: translation?.name || row.slug,
      description: translation?.description || null,
      scheduleInfo: translation?.scheduleInfo || null,
      via: translation?.via || null,
      distanceKm: row.distanceKm,
      durationMinutes: row.durationMinutes,
      fare: row.fare,
      currency: row.currency,
      color: row.color,
      origin: this.toPlacePointSummary(row.originPlace, locale),
      destination: this.toPlacePointSummary(row.destinationPlace, locale),
      stopsCount: row.stops.length,
      isFallbackLocale: isFallback,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private toDetailView(row: RouteRow, locale: ResolvedLocale): TransportRouteDetailView {
    const flat = this.toFlatView(row, locale);

    const stops: RouteStopView[] = row.stops.map((s) => ({
      id: s.id,
      sequence: s.sequence,
      stopType: s.stopType,
      timeFromStartMinutes: s.timeFromStartMinutes,
      fareFromOrigin: s.fareFromOrigin,
      notes: s.notes,
      place: this.toPlacePointSummary(s.place, locale),
    }));

    return {
      ...flat,
      geometry: row.geometry as unknown as {
        type: 'LineString';
        coordinates: [number, number][];
      },
      stops,
    };
  }

  private toPlacePointSummary(
    place: Prisma.PlaceGetPayload<{
      include: {
        translations: true;
        category: { include: { translations: true } };
      };
    }>,
    locale: ResolvedLocale,
  ): PlacePointSummary {
    const { translation } = this.resolvePlaceTranslation(place.translations, locale);
    return {
      id: place.id,
      slug: place.slug,
      name: translation?.name || place.slug,
      latitude: place.latitude,
      longitude: place.longitude,
      categoryIcon: place.category?.icon,
      categoryColor: place.category?.color,
    };
  }

  private resolveTranslation<T extends { locale: Locale }>(
    translations: T[],
    requestedLocale: ResolvedLocale,
  ): { translation: T | null; isFallback: boolean } {
    if (!translations.length) {
      return { translation: null, isFallback: false };
    }

    const target = (requestedLocale.toUpperCase() as Locale);
    const match = translations.find((t) => t.locale === target);
    if (match) {
      return { translation: match, isFallback: false };
    }

    const fallbackLocale = target === Locale.AR ? Locale.EN : Locale.AR;
    const fallback = translations.find((t) => t.locale === fallbackLocale);
    return {
      translation: fallback || translations[0],
      isFallback: true,
    };
  }

  private resolvePlaceTranslation<T extends { locale: Locale; name: string }>(
    translations: T[],
    requestedLocale: ResolvedLocale,
  ): { translation: T | null; isFallback: boolean } {
    return this.resolveTranslation(translations, requestedLocale);
  }
}
