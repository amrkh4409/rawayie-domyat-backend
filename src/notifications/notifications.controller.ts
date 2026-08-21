import {
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { OwnershipGuard } from '../common/guards/ownership.guard';
import { OwnedResource } from '../common/decorators/owned-resource.decorator';
import { ParseCuidPipe } from '../common/pipes/parse-cuid.pipe';
import { NotificationsService } from './notifications.service';
import { QueryNotificationDto } from './dto/query-notification.dto';

const ACCESS_COOKIE_SECURITY = 'access_token';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiCookieAuth(ACCESS_COOKIE_SECURITY)
@UseGuards(CsrfGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @ApiOperation({
    summary: 'List notifications (paginated, filterable)',
    description:
      'Unread first, then newest. Returns unreadCount alongside the paginated data.',
  })
  @ApiOkResponse({
    description: 'Paginated notification list with unreadCount',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Get()
  findMine(
    @CurrentUser('sub') userId: string,
    @Query() query: QueryNotificationDto,
  ) {
    return this.notificationsService.findMine(userId, query);
  }

  @ApiOperation({ summary: 'Get unread notification count' })
  @ApiOkResponse({ description: 'Returns { count: number }' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Get('unread-count')
  unreadCount(@CurrentUser('sub') userId: string) {
    return this.notificationsService.unreadCount(userId);
  }

  @ApiOperation({ summary: 'Mark all notifications as read' })
  @ApiOkResponse({
    description: 'Returns { count: number } of updated notifications',
  })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @Patch('read-all')
  markAllRead(@CurrentUser('sub') userId: string) {
    return this.notificationsService.markAllRead(userId);
  }

  @ApiOperation({ summary: 'Mark a notification as read' })
  @ApiOkResponse({ description: 'Notification marked as read' })
  @ApiUnauthorizedResponse({ description: 'Missing/invalid access token' })
  @ApiNotFoundResponse({ description: 'Notification not found' })
  @ApiParam({ name: 'id', description: 'Notification CUID' })
  @OwnedResource({ model: 'notification', ownerField: 'userId' })
  @UseGuards(OwnershipGuard, CsrfGuard)
  @Patch(':id/read')
  markRead(
    @Param('id', ParseCuidPipe) id: string,
    @CurrentUser('sub') userId: string,
  ) {
    return this.notificationsService.markRead(userId, id);
  }
}
