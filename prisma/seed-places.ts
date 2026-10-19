// prisma/seed-places.ts

import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  Locale,
  PlaceMediaType,
  PlaceMediaProvider,
  PlaceStatus,
  PrismaClient,
} from 'generated/prisma/client';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set - check your .env file');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

interface CategoryDatasetItem {
  slug: string;
  icon: string;
  color: string;
  order: number;
  translations: {
    locale: string;
    name: string;
    description: string;
  }[];
}

interface PlaceDatasetItem {
  slug: string;
  categorySlug: string;
  status: string;
  latitude: number;
  longitude: number;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  googleMapsUrl?: string | null;
  isFeatured?: boolean;
  isVerified?: boolean;
  openingHours?: Record<string, any> | null;
  translations: {
    locale: string;
    name: string;
    shortDescription?: string | null;
    description?: string | null;
    address?: string | null;
    extraInfo?: Record<string, any> | null;
  }[];
  media?: {
    type: string;
    provider: string;
    url: string;
    thumbnailUrl?: string | null;
    title?: string | null;
    caption?: string | null;
    sortOrder: number;
    metadata?: Record<string, any> | null;
  }[];
}

interface PlacesDataset {
  categories: CategoryDatasetItem[];
  places: PlaceDatasetItem[];
}

async function main() {
  console.log('🌱 Seeding Place Categories & Curated Places for Damietta...');

  // Find an admin user to associate with created places
  let author = await prisma.user.findFirst({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN', 'EDITOR'] } },
  });

  if (!author) {
    author = await prisma.user.findFirst();
  }

  if (!author) {
    throw new Error('No user found in database. Run main seed first.');
  }

  // Load curated dataset from prisma/places-dataset.json
  const datasetPath = path.join(__dirname, 'places-dataset.json');
  if (!fs.existsSync(datasetPath)) {
    throw new Error(`Curated dataset file not found at: ${datasetPath}`);
  }

  const dataset: PlacesDataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

  // 1. Seed Categories
  const categoryMap = new Map<string, string>();

  for (const cat of dataset.categories) {
    const upserted = await prisma.placeCategory.upsert({
      where: { slug: cat.slug },
      create: {
        slug: cat.slug,
        icon: cat.icon,
        color: cat.color,
        order: cat.order,
        translations: {
          create: cat.translations.map((t) => ({
            locale: t.locale as Locale,
            name: t.name,
            description: t.description,
          })),
        },
      },
      update: {
        icon: cat.icon,
        color: cat.color,
        order: cat.order,
      },
    });

    for (const t of cat.translations) {
      await prisma.placeCategoryTranslation.upsert({
        where: {
          categoryId_locale: {
            categoryId: upserted.id,
            locale: t.locale as Locale,
          },
        },
        create: {
          categoryId: upserted.id,
          locale: t.locale as Locale,
          name: t.name,
          description: t.description,
        },
        update: {
          name: t.name,
          description: t.description,
        },
      });
    }

    categoryMap.set(cat.slug, upserted.id);
  }

  console.log(`✅ Seeded ${categoryMap.size} place categories (including government, tourism, furniture, dining, etc.).`);

  // 2. Seed Landmark Places
  let seededCount = 0;

  for (const p of dataset.places) {
    const categoryId = categoryMap.get(p.categorySlug);
    if (!categoryId) {
      console.warn(`⚠️ Warning: Category "${p.categorySlug}" not found for place "${p.slug}". Skipping.`);
      continue;
    }

    const placeStatus = (p.status as PlaceStatus) || PlaceStatus.PUBLISHED;

    const upserted = await prisma.place.upsert({
      where: { slug: p.slug },
      create: {
        slug: p.slug,
        status: placeStatus,
        latitude: p.latitude,
        longitude: p.longitude,
        phone: p.phone ?? null,
        email: p.email ?? null,
        website: p.website ?? null,
        googleMapsUrl: p.googleMapsUrl ?? null,
        openingHours: p.openingHours ?? undefined,
        isFeatured: p.isFeatured ?? false,
        isVerified: p.isVerified ?? false,
        categoryId,
        createdById: author.id,
        translations: {
          create: p.translations.map((t) => ({
            locale: t.locale as Locale,
            name: t.name,
            shortDescription: t.shortDescription ?? null,
            description: t.description ?? null,
            address: t.address ?? null,
            extraInfo: t.extraInfo ?? undefined,
          })),
        },
      },
      update: {
        latitude: p.latitude,
        longitude: p.longitude,
        phone: p.phone ?? null,
        email: p.email ?? null,
        website: p.website ?? null,
        googleMapsUrl: p.googleMapsUrl ?? null,
        openingHours: p.openingHours ?? undefined,
        isFeatured: p.isFeatured ?? false,
        isVerified: p.isVerified ?? false,
        categoryId,
      },
    });

    for (const t of p.translations) {
      await prisma.placeTranslation.upsert({
        where: {
          placeId_locale: {
            placeId: upserted.id,
            locale: t.locale as Locale,
          },
        },
        create: {
          placeId: upserted.id,
          locale: t.locale as Locale,
          name: t.name,
          shortDescription: t.shortDescription ?? null,
          description: t.description ?? null,
          address: t.address ?? null,
          extraInfo: t.extraInfo ?? undefined,
        },
        update: {
          name: t.name,
          shortDescription: t.shortDescription ?? null,
          description: t.description ?? null,
          address: t.address ?? null,
          extraInfo: t.extraInfo ?? undefined,
        },
      });
    }

    // Seed Media if available
    if (p.media && p.media.length > 0) {
      await prisma.placeMedia.deleteMany({ where: { placeId: upserted.id } });
      await prisma.placeMedia.createMany({
        data: p.media.map((m) => ({
          placeId: upserted.id,
          type: (m.type as PlaceMediaType) || PlaceMediaType.IMAGE,
          provider: (m.provider as PlaceMediaProvider) || PlaceMediaProvider.EXTERNAL,
          url: m.url,
          thumbnailUrl: m.thumbnailUrl ?? null,
          title: m.title ?? null,
          caption: m.caption ?? null,
          sortOrder: m.sortOrder ?? 0,
          metadata: m.metadata ?? undefined,
        })),
      });
    }

    seededCount++;
  }

  console.log(`✅ Successfully seeded ${seededCount} curated Damietta places with full bilingual translations and media.`);
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
