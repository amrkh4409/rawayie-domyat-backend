import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ description: 'One-time password-reset JWT' })
  @IsNotEmpty()
  @IsString()
  token: string;

  @ApiProperty({ minLength: 8, description: 'New plaintext password' })
  @IsString()
  @MinLength(8)
  newPassword: string;
}
