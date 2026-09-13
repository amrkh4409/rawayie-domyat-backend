# Rawaya Domyat — Places & Maps Platform Architecture & Roadmap

> **Status:** Planning & Design  
> **Target Subsystems:** `backend` (NestJS 11 + Prisma ORM 7 + PostgreSQL), `frontend` (Next.js 16 App Router + Tailwind 4 + React 19)

---

## 1. Vision & Core Principles

Rawaya Domyat's **Places & Maps** platform transforms Rawaya from an editorial cultural publication into a **civic discovery, local intelligence, and spatial navigation guide for Damietta Governorate**.

### Guiding Principles:
1. **Rawaya Owns Its Domain**: Places, operating hours, rich media, and descriptions live inside Rawaya's database. The map engine (MapLibre, Leaflet, Mapbox) is merely a presentation canvas.
2. **First-Class Editorial Depth**: A place is not just a coordinate on a tile. It has rich bilingual stories, verified contacts, operational schedules, and immersive galleries.
3. **Adaptive Media**: Media sections dynamically adapt. If a place has 0 videos, no empty video player renders. If it has 0 photos, no broken gallery appears.
4. **Architectural Consistency**: Adheres strictly to established patterns across both codebases:
   - Backend: NestJS 11 controllers/services, Prisma 7 CUIDs, `@Public()` vs `@MinRole()`, `@Locale()`, `CsrfGuard`, `AuditLogService`, and Style-A envelopes.
   - Frontend: Next.js 16 App Router under `[locale]/(public)`, TanStack Query, `next-intl`, Tailwind v4, and Radix UI.

---

## 2. Multi-Phase Roadmap

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ PHASE 1: DATABASE & BACKEND CORE                                         │
│ • Prisma 7 Models (Place, PlaceTranslation, PlaceCategory, PlaceMedia)   │
│ • NestJS Modules: PlaceCategoriesModule & PlacesModule                   │
│ • Public endpoints, filtering (bounds, proximity, category, search)      │
│ • Admin CRUD with audit logging & CSRF protection                        │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ PHASE 2: FRONTEND DATA LAYER & CONTRACTS                                 │
│ • TypeScript models mirroring backend DTOs & Zod schemas                 │
│ • API client functions (src/lib/api/places.ts)                           │
│ • TanStack React Query hooks (usePlaces, usePlace, usePlaceCategories)   │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ PHASE 3: INTERACTIVE MAP & EXPLORER (/places)                            │
│ • MapLibre GL / Leaflet provider-agnostic canvas                         │
│ • Dynamic category filter pills and search bar                           │
│ • Interactive SVG pins color-coded by category                           │
│ • Mobile-first quick preview bottom sheet & desktop floating card        │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ PHASE 4: PLACE DETAILS & ADAPTIVE MEDIA GALLERY (/places/[slug])         │
│ • Editorial hero with verified badges & quick contact actions            │
│ • Operating hours widget (with live "Open Now / Closed" indicator)       │
│ • Adaptive photo gallery with full-screen accessible lightbox            │
│ • YouTube facade video player (zero iframe penalty until click)          │
│ • Location card with "Get Directions" deep-linking                       │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ PHASE 5: EDITORIAL STUDIO & MANAGEMENT                                   │
│ • Admin places dashboard with status toggles                             │
│ • Place editor form with interactive coordinate picker & media manager   │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼─────────────────────────────────────┐
│ FUTURE: DIRECTIONS & PUBLIC TRANSIT                                      │
│ • In-app multi-modal routing (OSRM / Valhalla)                           │
│ • Transit Lines, Stops, Schedules, and Microbus lines                    │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Detailed Data Model (Phase 1)

```prisma
enum PlaceStatus {
  DRAFT
  PUBLISHED
  ARCHIVED
}

enum PlaceMediaType {
  IMAGE
  VIDEO
}

enum PlaceMediaProvider {
  UPLOAD      // Processed via Rawaya Media pipeline (WebP, S3/local)
  YOUTUBE     // YouTube video ID / URL
  EXTERNAL    // Direct external URL / CDN
}

model PlaceCategory {
  id           String                     @id @default(cuid())
  slug         String                     @unique
  icon         String                     // Lucide/Solar icon name: 'hospital', 'school', 'utensils', etc.
  color        String?                    // Hex code for map pins, e.g. '#E11D48'
  order        Int                        @default(0)
  parentId     String?                    @map("parent_id")
  parent       PlaceCategory?             @relation("PlaceCategoryHierarchy", fields: [parentId], references: [id], onDelete: SetNull)
  children     PlaceCategory[]            @relation("PlaceCategoryHierarchy")
  createdAt    DateTime                   @default(now()) @map("created_at")
  updatedAt    DateTime                   @updatedAt @map("updated_at")

  translations PlaceCategoryTranslation[]
  places       Place[]

  @@index([parentId])
  @@map("place_categories")
}

model PlaceCategoryTranslation {
  id          String        @id @default(cuid())
  categoryId  String        @map("category_id")
  category    PlaceCategory @relation(fields: [categoryId], references: [id], onDelete: Cascade)
  locale      Locale
  name        String
  description String?

  @@unique([categoryId, locale])
  @@map("place_category_translations")
}

model Place {
  id              String         @id @default(cuid())
  slug            String         @unique
  status          PlaceStatus    @default(PUBLISHED)
  
  // Coordinates (WGS84)
  latitude        Float
  longitude       Float
  
  // Contact & Social
  phone           String?
  email           String?
  website         String?
  facebook        String?
  instagram       String?
  googleMapsUrl   String?        @map("google_maps_url")
  
  // Operating Hours (JSON)
  // Format: { "saturday": { "open": "09:00", "close": "22:00", "closed": false }, ... }
  openingHours    Json?          @map("opening_hours")
  
  // Metadata & Flags
  isFeatured      Boolean        @default(false) @map("is_featured")
  isVerified      Boolean        @default(false) @map("is_verified")
  viewCount       Int            @default(0) @map("view_count")
  
  // Relationships
  categoryId      String         @map("category_id")
  category        PlaceCategory  @relation(fields: [categoryId], references: [id], onDelete: Restrict)
  coverImageId    String?        @map("cover_image_id")
  coverImage      Media?         @relation("PlaceCoverImage", fields: [coverImageId], references: [id], onDelete: SetNull)
  
  createdById     String         @map("created_by_id")
  createdBy       User           @relation(fields: [createdById], references: [id], onDelete: Restrict)
  
  createdAt       DateTime       @default(now()) @map("created_at")
  updatedAt       DateTime       @updatedAt @map("updated_at")
  deletedAt       DateTime?      @map("deleted_at")

  translations    PlaceTranslation[]
  media           PlaceMedia[]

  @@index([status])
  @@index([categoryId])
  @@index([latitude, longitude])
  @@map("places")
}

model PlaceTranslation {
  id               String   @id @default(cuid())
  placeId          String   @map("place_id")
  place            Place    @relation(fields: [placeId], references: [id], onDelete: Cascade)
  locale           Locale
  name             String
  shortDescription String?  @map("short_description")
  description      String?
  address          String?
  extraInfo        Json?    @map("extra_info")

  @@unique([placeId, locale])
  @@map("place_translations")
}

model PlaceMedia {
  id           String             @id @default(cuid())
  placeId      String             @map("place_id")
  place        Place              @relation(fields: [placeId], references: [id], onDelete: Cascade)
  
  type         PlaceMediaType     @default(IMAGE)
  provider     PlaceMediaProvider @default(UPLOAD)
  
  url          String
  thumbnailUrl String?            @map("thumbnail_url")
  title        String?
  caption      String?
  sortOrder    Int                @default(0) @map("sort_order")
  metadata     Json?              // e.g. { youtubeId, duration, photographerCredit }
  
  mediaId      String?            @map("media_id")
  media        Media?             @relation(fields: [mediaId], references: [id], onDelete: SetNull)
  
  createdAt    DateTime           @default(now()) @map("created_at")
  updatedAt    DateTime           @updatedAt @map("updated_at")

  @@index([placeId, sortOrder])
  @@map("place_media")
}
```

---

## 4. Backend API Contract (Phase 1)

### Place Categories (`/place-categories`)
* `GET /place-categories` 🔓: List/tree of categories with place counts resolved to locale (`?locale=ar`).
* `GET /place-categories/:slug` 🔓: Category detail by slug.
* `POST /place-categories` 🔒 `@MinRole(EDITOR)`: Create category with translations, icon, color.
* `PATCH /place-categories/:id` 🔒 `@MinRole(EDITOR)`: Update category.
* `DELETE /place-categories/:id` 🔒 `@MinRole(ADMIN)`: Delete category.

### Places (`/places`)
* `GET /places` 🔓: Paginated places list (Style-A envelope):
  * Query parameters: `page`, `limit`, `categoryId`, `search`, `bounds` (`neLat,neLng,swLat,swLng`), `near` (`lat,lng,radiusKm`), `sort` (`newest`, `mostViewed`, `distance`).
* `GET /places/:slug` 🔓: Full detail by slug (increments `viewCount`, returns resolved translations, structured opening hours, ordered media items).
* `POST /places` 🔒 `@MinRole(EDITOR)`: Create place with translations, coordinates, and media array.
* `PATCH /places/:id` 🔒 `@MinRole(EDITOR)`: Partial update.
* `DELETE /places/:id` 🔒 `@MinRole(EDITOR)`: Soft delete (`deletedAt` timestamp).
* `POST /places/:id/media` 🔒 `@MinRole(EDITOR)`: Attach media items (photos or YouTube videos).
* `DELETE /places/:id/media/:mediaId` 🔒 `@MinRole(EDITOR)`: Remove a media item.
* `PATCH /places/:id/media/reorder` 🔒 `@MinRole(EDITOR)`: Update `sortOrder` for gallery items.
