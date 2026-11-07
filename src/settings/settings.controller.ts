import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from 'generated/prisma/client';
import { SettingsService } from './settings.service';
import { CreateCommunityGroupDto } from './dto/create-community-group.dto';
import { UpdateCommunityGroupDto } from './dto/update-community-group.dto';
import { UpsertSocialLinksDto } from './dto/upsert-social-links.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { MinRole } from '../common/decorators/min-role.decorator';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // ─────────────────────────────────────────────────────────────────────────
  // Public Endpoint
  // ─────────────────────────────────────────────────────────────────────────

  @ApiOperation({ summary: 'Get active community groups, social links, and public settings' })
  @Public()
  @Get('public')
  getPublicSettings() {
    return this.settingsService.getPublicSettings();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Admin Endpoints
  // ─────────────────────────────────────────────────────────────────────────

  @ApiOperation({ summary: 'Get all settings, community groups, and social links for admin' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Get('admin')
  getAdminSettings() {
    return this.settingsService.getAdminSettings();
  }

  @ApiOperation({ summary: 'Update site settings map' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch('admin')
  updateSettings(@Body() dto: UpdateSettingsDto) {
    return this.settingsService.updateSettings(dto);
  }

  @ApiOperation({ summary: 'Create a new community group' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Post('admin/community-groups')
  createCommunityGroup(@Body() dto: CreateCommunityGroupDto) {
    return this.settingsService.createCommunityGroup(dto);
  }

  @ApiOperation({ summary: 'Update a community group' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch('admin/community-groups/:id')
  updateCommunityGroup(
    @Param('id') id: string,
    @Body() dto: UpdateCommunityGroupDto,
  ) {
    return this.settingsService.updateCommunityGroup(id, dto);
  }

  @ApiOperation({ summary: 'Delete a community group' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Delete('admin/community-groups/:id')
  deleteCommunityGroup(@Param('id') id: string) {
    return this.settingsService.deleteCommunityGroup(id);
  }

  @ApiOperation({ summary: 'Batch upsert social links' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Put('admin/social-links')
  upsertSocialLinks(@Body() dto: UpsertSocialLinksDto) {
    return this.settingsService.upsertSocialLinks(dto);
  }

  @ApiOperation({ summary: 'Delete a social link' })
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiBearerAuth()
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Delete('admin/social-links/:id')
  deleteSocialLink(@Param('id') id: string) {
    return this.settingsService.deleteSocialLink(id);
  }
}

