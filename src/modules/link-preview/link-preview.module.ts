import { Module } from '@nestjs/common';
import { NewsModule } from '../content/news/news.module';
import { OrganizationModule } from '../content/organization/organization.module';
import { LinkPreviewController } from './link-preview.controller';
import { LinkPreviewService } from './link-preview.service';
import { SitemapController } from './sitemap.controller';
import { SitemapService } from './sitemap.service';

// Page-specific link previews and sitemap.xml for the website (see
// docs/link-previews.md).
@Module({
  imports: [OrganizationModule, NewsModule],
  controllers: [LinkPreviewController, SitemapController],
  providers: [LinkPreviewService, SitemapService],
})
export class LinkPreviewModule {}
