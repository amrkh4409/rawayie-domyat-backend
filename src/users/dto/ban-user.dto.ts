// users/dto/ban-user.dto.ts
//
// Body for PATCH /users/:id/ban. A simple boolean toggle; true bans, false
// unbans. The DTO stays dumb — "may I ban this target at all" is enforced in
// the service (an ADMIN cannot ban a SUPER_ADMIN, nobody can ban themselves).

import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class BanUserDto {
  @ApiProperty({ description: 'true bans, false unbans' })
  @IsBoolean()
  isBanned: boolean;
}
