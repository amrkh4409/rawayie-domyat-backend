-- CreateEnum
CREATE TYPE "TransportType" AS ENUM ('BUS', 'MICROBUS', 'TRAIN', 'FERRY', 'MINIBUS', 'TAXI', 'OTHER');

-- CreateEnum
CREATE TYPE "RouteStopType" AS ENUM ('ORIGIN', 'REGULAR', 'TRANSFER', 'DESTINATION');

-- CreateTable
CREATE TABLE "transport_routes" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "transport_type" "TransportType" NOT NULL DEFAULT 'MICROBUS',
    "status" "PlaceStatus" NOT NULL DEFAULT 'PUBLISHED',
    "origin_place_id" TEXT NOT NULL,
    "destination_place_id" TEXT NOT NULL,
    "geometry" JSONB NOT NULL,
    "distance_km" DOUBLE PRECISION,
    "duration_minutes" INTEGER,
    "fare" DOUBLE PRECISION,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "color" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "transport_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_route_translations" (
    "id" TEXT NOT NULL,
    "route_id" TEXT NOT NULL,
    "locale" "Locale" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "schedule_info" TEXT,
    "via" TEXT,

    CONSTRAINT "transport_route_translations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "route_stops" (
    "id" TEXT NOT NULL,
    "route_id" TEXT NOT NULL,
    "place_id" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "stop_type" "RouteStopType" NOT NULL DEFAULT 'REGULAR',
    "time_from_start_minutes" INTEGER,
    "fare_from_origin" DOUBLE PRECISION,
    "notes" TEXT,

    CONSTRAINT "route_stops_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "transport_routes_slug_key" ON "transport_routes"("slug");
CREATE INDEX "transport_routes_transport_type_status_idx" ON "transport_routes"("transport_type", "status");
CREATE INDEX "transport_routes_origin_place_id_idx" ON "transport_routes"("origin_place_id");
CREATE INDEX "transport_routes_destination_place_id_idx" ON "transport_routes"("destination_place_id");

-- CreateIndex
CREATE UNIQUE INDEX "transport_route_translations_route_id_locale_key" ON "transport_route_translations"("route_id", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "route_stops_route_id_sequence_key" ON "route_stops"("route_id", "sequence");
CREATE INDEX "route_stops_route_id_sequence_idx" ON "route_stops"("route_id", "sequence");
CREATE INDEX "route_stops_place_id_idx" ON "route_stops"("place_id");

-- AddForeignKey
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_origin_place_id_fkey" FOREIGN KEY ("origin_place_id") REFERENCES "places"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_destination_place_id_fkey" FOREIGN KEY ("destination_place_id") REFERENCES "places"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_route_translations" ADD CONSTRAINT "transport_route_translations_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_place_id_fkey" FOREIGN KEY ("place_id") REFERENCES "places"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
