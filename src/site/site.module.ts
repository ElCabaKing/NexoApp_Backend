import { Body, Controller, Get, Global, Module, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { AdminOnly } from '../auth/auth.decorators.js';
import { SiteService } from './site.service.js';

export class SiteDto {
  @IsBoolean()
  closed!: boolean;
}

@AdminOnly()
@Controller('admin/site')
export class AdminSiteController {
  constructor(private readonly site: SiteService) {}

  @Get()
  async read() {
    return { closed: await this.site.isClosed() };
  }

  @Put()
  async change(@Body() { closed }: SiteDto) {
    await this.site.setClosed(closed);
    return { closed };
  }
}

@Global()
@Module({
  controllers: [AdminSiteController],
  providers: [SiteService],
  exports: [SiteService],
})
export class SiteModule {}
