// users/dto/change-role.dto.ts
//
// Body for PATCH /users/:id/role. Which roles the caller may actually assign
// is a service-level rule (ADMIN can set ≤ EDITOR; only SUPER_ADMIN can set
// ADMIN/SUPER_ADMIN) — the DTO just guarantees a well-formed enum value.

import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { Role } from 'generated/prisma/client';

export class ChangeRoleDto {
  @ApiProperty({ enum: Role })
  @IsEnum(Role)
  role: Role;
}
