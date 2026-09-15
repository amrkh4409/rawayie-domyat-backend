// transport/transport.controller.ts

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Locale as LocaleEnum, Role } from 'generated/prisma/client';
import { TransportService } from './transport.service';
import { CreateTransportRouteDto } from './dto/create-transport-route.dto';
import { UpdateTransportRouteDto } from './dto/update-transport-route.dto';
import { QueryTransportRoutesDto } from './dto/query-transport-routes.dto';
import { RouteStopInputDto } from './dto/route-stop.dto';
import { Locale } from '../common/decorators/locale.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('transport')
@Controller('transport')
export class TransportController {
  constructor(private readonly transportService: TransportService) {}

  @ApiOperation({
    summary: 'List transit routes (supports search, transportType, hubId, origin, destination)',
  })
  @ApiOkResponse({ description: 'Paginated routes list' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description: 'Response language (ar | en)',
  })
  @Public()
  @Get('routes')
  list(@Query() query: QueryTransportRoutesDto, @Locale() locale: ResolvedLocale) {
    return this.transportService.list(query, locale);
  }

  @ApiOperation({
    summary: 'Get single transit route details by slug or CUID (includes GeoJSON geometry and ordered stops)',
  })
  @ApiOkResponse({ description: 'Full route detail with geometry and stops' })
  @ApiNotFoundResponse({ description: 'Route not found' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description: 'Response language (ar | en)',
  })
  @Public()
  @Get('routes/:slugOrId')
  detail(
    @Param('slugOrId') slugOrId: string,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.transportService.findBySlugOrId(slugOrId, locale);
  }

  @ApiOperation({
    summary: 'Get all routes connected to a given Transport Hub (grouped by departures, arrivals, transits)',
  })
  @ApiOkResponse({ description: 'Grouped routes for the hub' })
  @ApiNotFoundResponse({ description: 'Hub not found' })
  @ApiQuery({
    name: 'locale',
    enum: LocaleEnum,
    required: false,
    description: 'Response language (ar | en)',
  })
  @Public()
  @Get('hubs/:placeIdOrSlug/routes')
  hubRoutes(
    @Param('placeIdOrSlug') placeIdOrSlug: string,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.transportService.findRoutesByHub(placeIdOrSlug, locale);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a new transport route (EDITOR+)' })
  @ApiCreatedResponse({ description: 'Route created' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'transport_route.created', entityType: 'TransportRoute' })
  @Post('routes')
  create(
    @Body() dto: CreateTransportRouteDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.transportService.create(dto, userId);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update a transport route (EDITOR+)' })
  @ApiOkResponse({ description: 'Route updated' })
  @ApiNotFoundResponse({ description: 'Route not found' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'transport_route.updated', entityType: 'TransportRoute' })
  @Patch('routes/:id')
  update(
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: UpdateTransportRouteDto,
  ) {
    return this.transportService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Soft-delete a transport route (EDITOR+)' })
  @ApiNoContentResponse({ description: 'Route deleted' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'transport_route.deleted', entityType: 'TransportRoute' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('routes/:id')
  async remove(@Param('id', ParseCuidPipe) id: string): Promise<void> {
    await this.transportService.remove(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update / reorder stops for a route (EDITOR+)' })
  @ApiOkResponse({ description: 'Stops updated' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.EDITOR)
  @Audited({ action: 'transport_route.stops_updated', entityType: 'TransportRoute' })
  @Put('routes/:id/stops')
  updateStops(
    @Param('id', ParseCuidPipe) id: string,
    @Body() stops: RouteStopInputDto[],
  ) {
    return this.transportService.updateStops(id, stops);
  }
}
