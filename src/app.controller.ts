import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import { Public } from './common/decorators/public.decorator';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  // Root "hello world" is diagnostic, like /health — JwtAuthGuard protects
  // everything by default, so opt this route out explicitly.
  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
