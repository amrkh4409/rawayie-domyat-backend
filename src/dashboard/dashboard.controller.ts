// dashboard/dashboard.controller.ts
//
// Admin dashboard endpoints — read-only. Writes happen automatically
// through AuditLogService injection elsewhere.
//
//   GET /dashboard/overview         EDITOR+     article counts, pending comments, total users
//   GET /dashboard/articles/top     EDITOR+     most-read articles by view count or bookmarks
//   GET /dashboard/users/stats      ADMIN+      registrations over time, active authors
//   GET /dashboard/audit-log        SUPER_ADMIN paginated activity feed

import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Locale } from '../common/decorators/locale.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Role } from 'generated/prisma/client';
import type { ResolvedLocale } from '../common/i18n/locale.constants';
import { DashboardService } from './dashboard.service';
import { QueryTopArticlesDto } from './dto/query-top-articles.dto';
import { QueryUserStatsDto } from './dto/query-user-stats.dto';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('dashboard')
@ApiBearerAuth()
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@UseGuards(RolesGuard, CsrfGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @ApiOperation({ summary: 'Dashboard overview (EDITOR+)' })
  @ApiOkResponse({
    description: 'Article counts by status, pending comments, total users',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @Get('overview')
  overview(@CurrentUser('sub') _userId: string) {
    return this.dashboardService.getOverview();
  }

  @ApiOperation({ summary: 'Top articles by views or bookmarks (EDITOR+)' })
  @ApiOkResponse({ description: 'Top articles list' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires EDITOR or above' })
  @ApiQuery({
    name: 'sortBy',
    enum: ['views', 'bookmarks'],
    required: false,
    default: 'views',
    description: 'Sort metric',
  })
  @ApiQuery({
    name: 'range',
    enum: ['week', 'month', 'all'],
    required: false,
    default: 'all',
    description: 'Time range filter',
  })
  @Roles(Role.EDITOR, Role.ADMIN, Role.SUPER_ADMIN)
  @Get('articles/top')
  topArticles(
    @CurrentUser('sub') _userId: string,
    @Query() query: QueryTopArticlesDto,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.dashboardService.getTopArticles(query, locale);
  }

  @ApiOperation({
    summary: 'User stats: registrations over time + active authors (ADMIN+)',
  })
  @ApiOkResponse({
    description: 'Registration chart data and active author count',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN or above' })
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @Get('users/stats')
  userStats(
    @CurrentUser('sub') _userId: string,
    @Query() query: QueryUserStatsDto,
  ) {
    return this.dashboardService.getUserStats(query.range ?? 'month');
  }

  @ApiOperation({ summary: 'Audit log activity feed (SUPER_ADMIN)' })
  @ApiOkResponse({
    description:
      'Audit log entries with actor details. actorId is null for system-triggered actions or when the actor account has been deleted (SetNull cascade).',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiForbiddenResponse({ description: 'Requires SUPER_ADMIN' })
  @Roles(Role.SUPER_ADMIN)
  @Get('audit-log')
  auditLog(
    @CurrentUser('sub') _userId: string,
    @Query() query: QueryAuditLogDto,
  ) {
    return this.dashboardService.getAuditLog(query);
  }
}
