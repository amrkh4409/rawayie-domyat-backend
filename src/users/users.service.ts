// users/users.service.ts
//
// Everything under /users (§6.2 of the plan). Split from the auth module by
// concern: AuthService owns credentials/sessions/tokens, UsersService owns
// the user record itself — profile reads/writes for the owner, and the
// admin surface (list/detail/role/ban/delete).
//
// Role-change permissions (§6.2): ADMIN may assign roles at or below EDITOR;
// only SUPER_ADMIN may assign ADMIN/SUPER_ADMIN. Ban is ADMIN+ but an ADMIN
// cannot ban a SUPER_ADMIN. Delete is SUPER_ADMIN-only.
//
// Deletion is ANONYMIZE + soft-delete, not a hard row drop: Article.author is
// onDelete: Restrict (the plan preserves content when an author is removed —
// §5.1 "ownership transferable by admin instead"), and a cascade would shred
// content history. So the row keeps its id and relations, but every piece of
// PII is wiped, the email is freed for re-registration, and deletedAt gates
// the account out of every read path.
//
// Sessions: because the User row has no tokenVersion (a documented tradeoff —
// see auth/auth.service.ts), role changes and bans can't invalidate an already
// issued access token. The closest lever we have is revoking the target's
// refresh tokens, so a stale-privilege session can't be EXTENDED past the
// short access TTL (10–15 min). We revoke on role change and ban accordingly.

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma, Role } from 'generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { SafeUser } from '../auth/auth.service';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface';
import { roleLevel } from '../common/roles/role-levels';
import { UpdateMeDto } from './dto/update-me.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { BanUserDto } from './dto/ban-user.dto';

// Same allow-list philosophy as auth: never select passwordHash or anything
// else the client has no business reading.
const PROFILE_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  avatarUrl: true,
} as const;

// Admin detail view — profile + moderation/account state fields.
const DETAIL_SELECT = {
  ...PROFILE_SELECT,
  bio: true,
  isActive: true,
  isBanned: true,
  emailVerifiedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

// List view keeps rows compact; deleted accounts are excluded entirely.
const LIST_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  avatarUrl: true,
  isActive: true,
  isBanned: true,
  createdAt: true,
} as const;

export interface PaginatedUsers {
  items: Array<Prisma.UserGetPayload<{ select: typeof LIST_SELECT }>>;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type UserDetail = Prisma.UserGetPayload<{
  select: typeof DETAIL_SELECT;
}>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Own profile for GET /users/me. Same shape as /auth/me. */
  async getMe(userId: string): Promise<SafeUser> {
    const user = await this.findActiveUser(userId, PROFILE_SELECT);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    return user;
  }

  /**
   * PATCH /users/me — the owner edits their own profile. Only the fields
   * actually present in the body are touched; null clears bio/avatarUrl.
   */
  async updateMe(userId: string, dto: UpdateMeDto): Promise<SafeUser> {
    const existing = await this.findActiveUser(userId, PROFILE_SELECT);
    if (!existing) {
      throw new UnauthorizedException('User not found');
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.bio !== undefined) {
      data.bio = dto.bio;
    }
    if (dto.avatarUrl !== undefined) {
      data.avatarUrl = dto.avatarUrl;
    }

    return this.prisma.user.update({
      where: { id: userId },
      data,
      select: PROFILE_SELECT,
    });
  }

  /** GET /users — ADMIN+ list/search, paginated, excludes deleted accounts. */
  async list(query: QueryUsersDto): Promise<PaginatedUsers> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (query.search) {
      where.OR = [
        { email: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.role !== undefined) {
      where.role = query.role;
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: LIST_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /** GET /users/:id — ADMIN+ admin detail view. */
  async getDetail(id: string): Promise<UserDetail> {
    const user = await this.findActiveUser(id, DETAIL_SELECT);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  /**
   * PATCH /users/:id/role — ADMIN can assign up to EDITOR; only SUPER_ADMIN
   * can assign ADMIN or SUPER_ADMIN. Nobody may change their own role.
   */
  async changeRole(
    actor: JwtPayload,
    targetId: string,
    dto: ChangeRoleDto,
  ): Promise<UserDetail> {
    this.ensureNotSelf(actor, targetId, 'change your own role');

    const canAssign =
      roleLevel(dto.role) < roleLevel(actor.role) ||
      actor.role === Role.SUPER_ADMIN;
    if (!canAssign) {
      throw new ForbiddenException(
        'Insufficient privileges to assign this role',
      );
    }

    const target = await this.findActiveUser(targetId, DETAIL_SELECT);
    if (!target) {
      throw new NotFoundException('User not found');
    }
    if (target.role === dto.role) {
      return target; // idempotent — a no-op role change is not an audit event
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetId },
        data: { role: dto.role },
        select: DETAIL_SELECT,
      }),
      this.revokeSessions(targetId),
      this.prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'user_role_changed',
          entityType: 'user',
          entityId: targetId,
          metadata: { from: target.role, to: dto.role },
        },
      }),
    ]);

    return this.getDetail(targetId);
  }

  /**
   * PATCH /users/:id/ban — ADMIN+ toggle. An ADMIN cannot ban a SUPER_ADMIN
   * (only a peer super admin can), and nobody can ban themselves. Banning
   * revokes the target's refresh tokens so the account can't refresh past the
   * current access token's short TTL; unbans are plain toggles (the banned
   * user simply logs in again).
   */
  async setBan(
    actor: JwtPayload,
    targetId: string,
    dto: BanUserDto,
  ): Promise<UserDetail> {
    this.ensureNotSelf(actor, targetId, 'ban yourself');

    const target = await this.findActiveUser(targetId, {
      id: true,
      role: true,
      isBanned: true,
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }
    if (actor.role === Role.ADMIN && target.role === Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a super admin can ban a super admin');
    }
    if (target.isBanned === dto.isBanned) {
      return this.getDetail(targetId); // idempotent
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetId },
        data: { isBanned: dto.isBanned },
        select: DETAIL_SELECT,
      }),
      ...(dto.isBanned ? [this.revokeSessions(targetId)] : []),
      this.prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          action: dto.isBanned ? 'user_banned' : 'user_unbanned',
          entityType: 'user',
          entityId: targetId,
        },
      }),
    ]);

    return this.getDetail(targetId);
  }

  /**
   * DELETE /users/:id — SUPER_ADMIN only. Anonymize + soft-delete: wipe PII,
   * free the email for a future account, disable, and gate the row out of
   * every read path via deletedAt. The actor can't delete their own account.
   */
  async remove(actor: JwtPayload, targetId: string): Promise<void> {
    this.ensureNotSelf(actor, targetId, 'delete your own account');

    const target = await this.findActiveUser(targetId, { id: true });
    if (!target) {
      throw new NotFoundException('User not found');
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetId },
        data: {
          deletedAt: now,
          isActive: false,
          isBanned: true,
          email: `deleted_${targetId}@anon.invalid`,
          name: 'Deleted User',
          passwordHash: randomBytes(32).toString('hex'),
          avatarUrl: null,
          bio: null,
        },
      }),
      this.revokeSessions(targetId),
      this.prisma.auditLog.create({
        data: {
          actorId: actor.sub,
          action: 'user_deleted',
          entityType: 'user',
          entityId: targetId,
        },
      }),
    ]);
  }

  /**
   * Shared read helper: an id that must resolve to a live (non-deleted)
   * account. Keeping deletedAt: null on every lookup is what makes the soft
   * delete actually work — without it, deleted rows would keep coming back.
   */
  private async findActiveUser<S extends Prisma.UserSelect>(
    id: string,
    select: S,
  ): Promise<Prisma.UserGetPayload<{ select: S }> | null> {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select,
    });
  }

  private ensureNotSelf(
    actor: JwtPayload,
    targetId: string,
    action: string,
  ): void {
    if (actor.sub === targetId) {
      throw new ForbiddenException(`You cannot ${action}`);
    }
  }

  /**
   * Revokes every live refresh token for a user — the best-effort "kill
   * sessions on a privileged change" without a tokenVersion column (see the
   * class comment for the tradeoff).
   */
  private revokeSessions(userId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
