import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsEmail } from 'class-validator';

export class ForgotPasswordDto {
  @ApiProperty({ format: 'email' })
  @IsNotEmpty()
  @IsString()
  @IsEmail()
  email: string;
}
