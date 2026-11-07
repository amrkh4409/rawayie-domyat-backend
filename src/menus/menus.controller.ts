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
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { MenuLocation, Role } from 'generated/prisma/client';
import { MenusService } from './menus.service';
import { CreateMenuDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { CreateMenuItemDto } from './dto/create-menu-item.dto';
import { UpdateMenuItemDto } from './dto/update-menu-item.dto';
import { ReorderMenuItemsDto } from './dto/reorder-menu-items.dto';
import { Public } from '../common/decorators/public.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { MinRole } from '../common/decorators/min-role.decorator';
import { Locale } from '../common/decorators/locale.decorator';
import type { ResolvedLocale } from '../common/i18n/locale.constants';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('menus')
@Controller('menus')
export class MenusController {
  constructor(private readonly menusService: MenusService) {}

  // ─────────────────────────────────────────────────────────────────────────
  // Public Endpoints
  // ─────────────────────────────────────────────────────────────────────────

  @ApiOperation({ summary: 'Get all published menus grouped by location' })
  @Public()
  @Get('public')
  getPublicMenus(@Locale() locale: ResolvedLocale) {
    return this.menusService.getPublicMenus(locale);
  }

  @ApiOperation({ summary: 'Get single published menu by location (NAVBAR, FOOTER_PRIMARY, FOOTER_SECONDARY)' })
  @Public()
  @Get('location/:location')
  getPublicMenuByLocation(
    @Param('location') location: MenuLocation,
    @Locale() locale: ResolvedLocale,
  ) {
    return this.menusService.getPublicMenuByLocation(location, locale);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Admin Endpoints (ADMIN+)
  // ─────────────────────────────────────────────────────────────────────────

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'List all menus for admin dashboard' })
  @UseGuards(RolesGuard)
  @MinRole(Role.ADMIN)
  @Get()
  listAdmin() {
    return this.menusService.listAdmin();
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Get menu details with complete item tree for editing' })
  @UseGuards(RolesGuard)
  @MinRole(Role.ADMIN)
  @Get(':id')
  getAdminMenu(@Param('id') id: string) {
    return this.menusService.getAdminMenu(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Create a new menu' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Post()
  createMenu(@Body() dto: CreateMenuDto) {
    return this.menusService.createMenu(dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update menu metadata' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch(':id')
  updateMenu(@Param('id') id: string, @Body() dto: UpdateMenuDto) {
    return this.menusService.updateMenu(id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a menu' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async removeMenu(@Param('id') id: string): Promise<void> {
    await this.menusService.removeMenu(id);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Item Endpoints
  // ─────────────────────────────────────────────────────────────────────────

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Add a menu item or sub-item' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Post(':id/items')
  addItem(@Param('id') menuId: string, @Body() dto: CreateMenuItemDto) {
    return this.menusService.addItem(menuId, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Reorder menu items' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch(':id/items/reorder')
  reorderItems(
    @Param('id') menuId: string,
    @Body() dto: ReorderMenuItemsDto,
  ) {
    return this.menusService.reorderItems(menuId, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update a menu item' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch(':id/items/:itemId')
  updateItem(
    @Param('id') menuId: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateMenuItemDto,
  ) {
    return this.menusService.updateItem(menuId, itemId, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Delete a menu item' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id/items/:itemId')
  async removeItem(
    @Param('id') menuId: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    await this.menusService.removeItem(menuId, itemId);
  }
}

