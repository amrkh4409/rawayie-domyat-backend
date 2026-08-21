import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class VerifyEmailDto {
  @ApiProperty({ description: 'One-time email-verification JWT' })
  @IsNotEmpty()
  @IsString()
  token: string;
}
