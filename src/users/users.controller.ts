// users/users.controller.ts
//
// All /users endpoints per plan §6.2. Every route is authenticated by the
// global JwtAuthGuard (registered in auth.module.ts); the admin surface adds
// @UseGuards(RolesGuard) + @MinRole() for the hierarchy gate:
//
//   GET  /users            ADMIN+  list/search (paginated)
//   GET  /users/me         any     own profile
//   GET  /users/:id        ADMIN+  admin detail
//   PATCH /users/me        any     own profile edit
//   PATCH /users/:id/role  ADMIN+  change role (≤EDITOR; SUPER_ADMIN for ADMIN)
//   PATCH /users/:id/ban   ADMIN+  ban/unban
//   DELETE /users/:id      SUPER_ADMIN  anonymize + soft delete
//
// The "me" routes are declared BEFORE the ":id" routes so the literal
// segment wins over the param (a cuid id can never be "me", but order still
// matters for Express). Mutating routes also carry @UseGuards(CsrfGuard):
// when authenticated via cookies (the browser path), the double-submit token
// must match — §6.11. Bearer-authenticated API clients are skipped by the
// guard automatically.

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MinRole } from '../common/decorators/min-role.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { Audited } from '../common/decorators/audited.decorator';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { Role } from 'generated/prisma/client';
import { UpdateMeDto } from './dto/update-me.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { BanUserDto } from './dto/ban-user.dto';

// OpenAPI security requirement name for the access-token cookie scheme (see
// common/swagger.ts). All /users routes are access-protected and accept both
// the bearer header and the access_token cookie.
const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Get own profile' })
  @ApiOkResponse({ description: 'Own safe profile' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return this.usersService.getMe(user.sub);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Update own profile' })
  @ApiOkResponse({ description: 'Updated safe profile' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiForbiddenResponse({ description: 'CSRF token missing/mismatched' })
  @UseGuards(CsrfGuard)
  @Patch('me')
  updateMe(@CurrentUser() user: JwtPayload, @Body() dto: UpdateMeDto) {
    return this.usersService.updateMe(user.sub, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'List/search users (ADMIN+)' })
  @ApiOkResponse({ description: 'Paginated user list' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN or above' })
  @UseGuards(RolesGuard)
  @MinRole(Role.ADMIN)
  @Get()
  list(@Query() query: QueryUsersDto) {
    return this.usersService.list(query);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Get a user by id (ADMIN+)' })
  @ApiOkResponse({ description: 'User detail' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN or above' })
  @UseGuards(RolesGuard)
  @MinRole(Role.ADMIN)
  @Get(':id')
  detail(@Param('id', ParseCuidPipe) id: string) {
    return this.usersService.getDetail(id);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Change a user role (ADMIN+)' })
  @ApiOkResponse({ description: 'Updated safe profile' })
  @ApiForbiddenResponse({ description: 'Insufficient role or CSRF mismatch' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch(':id/role')
  changeRole(
    @CurrentUser() actor: JwtPayload,
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: ChangeRoleDto,
  ) {
    return this.usersService.changeRole(actor, id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Ban or unban a user (ADMIN+)' })
  @ApiOkResponse({ description: 'Updated safe profile' })
  @ApiForbiddenResponse({ description: 'Insufficient role or CSRF mismatch' })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.ADMIN)
  @Patch(':id/ban')
  ban(
    @CurrentUser() actor: JwtPayload,
    @Param('id', ParseCuidPipe) id: string,
    @Body() dto: BanUserDto,
  ) {
    return this.usersService.setBan(actor, id, dto);
  }

  @ApiBearerAuth()
  @ApiCookieAuth(ACCESS_COOKIE_SECURITY)
  @ApiOperation({ summary: 'Anonymize + soft-delete a user (SUPER_ADMIN)' })
  @ApiNoContentResponse({ description: 'User removed' })
  @ApiForbiddenResponse({
    description: 'Requires SUPER_ADMIN or CSRF mismatch',
  })
  @UseGuards(RolesGuard, CsrfGuard)
  @MinRole(Role.SUPER_ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async remove(
    @CurrentUser() actor: JwtPayload,
    @Param('id', ParseCuidPipe) id: string,
  ): Promise<void> {
    await this.usersService.remove(actor, id);
  }
}
