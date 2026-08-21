import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, NotificationType } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueryNotificationDto } from './dto/query-notification.dto';

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  payload: true,
  isRead: true,
  createdAt: true,
} as const;

type NotificationRow = Prisma.NotificationGetPayload<{
  select: typeof NOTIFICATION_SELECT;
}>;

export interface NotificationView {
  id: string;
  type: NotificationType;
  payload: Record<string, unknown>;
  isRead: boolean;
  createdAt: Date;
}

export interface PaginatedNotifications {
  data: NotificationView[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    unreadCount: number;
  };
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Thin wrapper around prisma.notification.create(). Called only by
   * listeners — notifications are always a side-effect of something else
   * happening, never a first-class user action.
   */
  async create(input: {
    userId: string;
    type: NotificationType;
    payload: Prisma.InputJsonValue;
  }): Promise<NotificationView> {
    const row = await this.prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        payload: input.payload,
      },
      select: NOTIFICATION_SELECT,
    });
    return this.toView(row);
  }

  /**
   * Paginated list of the current user's notifications. Unread first,
   * then newest. userId always comes from req.user.sub — a user can only
   * ever see their own.
   */
  async findMine(
    userId: string,
    query: QueryNotificationDto,
  ): Promise<PaginatedNotifications> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.type && { type: query.type }),
      ...(query.isRead !== undefined && { isRead: query.isRead }),
    };

    const [rows, total, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        select: NOTIFICATION_SELECT,
        orderBy: [{ isRead: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return {
      data: rows.map((r) => this.toView(r)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        unreadCount,
      },
    };
  }

  /**
   * Mark a single notification as read. userId is included in the WHERE
   * clause as defense in depth — the ownership guard (step 8) should
   * already enforce this, but a guard bug must not turn into an
   * information leak.
   */
  async markRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationView> {
    const result = await this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true },
    });
    if (result.count === 0) {
      throw new NotFoundException('Notification not found');
    }

    const row = await this.prisma.notification.findUnique({
      where: { id: notificationId },
      select: NOTIFICATION_SELECT,
    });
    return this.toView(row!);
  }

  /**
   * Mark all unread notifications for a user as read.
   */
  async markAllRead(userId: string): Promise<{ count: number }> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { count: result.count };
  }

  /**
   * Get the unread count for a user.
   */
  async unreadCount(userId: string): Promise<{ count: number }> {
    const count = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { count };
  }

  private toView(row: NotificationRow): NotificationView {
    return {
      id: row.id,
      type: row.type,
      payload: row.payload as Record<string, unknown>,
      isRead: row.isRead,
      createdAt: row.createdAt,
    };
  }
}
