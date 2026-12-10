import { Controller, Get, Header } from '@nestjs/common';
import { SitemapService } from './sitemap.service';

// nginx serves this as https://sdl.org.mk/sitemap.xml (see deploy/nginx/frontend).
@Controller()
export class SitemapController {
  constructor(private readonly sitemap: SitemapService) {}

  @Get('sitemap.xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=3600')
  xml() {
    return this.sitemap.xml();
  }
}
