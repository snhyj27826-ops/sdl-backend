import { Controller, Get, Header, Req } from '@nestjs/common';
import { Request } from 'express';
import { LinkPreviewService } from './link-preview.service';

const PREFIX = '/api/link-preview';

// nginx sends link-preview crawlers (WhatsApp, Viber, Facebook…) here with
// the page path appended, e.g. /api/link-preview/news/some-article.
@Controller('link-preview')
export class LinkPreviewController {
  constructor(private readonly previews: LinkPreviewService) {}

  @Get(['', '*path'])
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=600')
  page(@Req() request: Request) {
    const path = request.path.startsWith(PREFIX)
      ? request.path.slice(PREFIX.length)
      : '';
    return this.previews.html(path);
  }
}
