import { Module } from '@nestjs/common';
import { OrganizationModule } from '../content/organization/organization.module';
import { LinkPreviewController } from './link-preview.controller';
import { LinkPreviewService } from './link-preview.service';

// Page-specific link previews for the website (see docs/link-previews.md).
@Module({
  imports: [OrganizationModule],
  controllers: [LinkPreviewController],
  providers: [LinkPreviewService],
})
export class LinkPreviewModule {}
