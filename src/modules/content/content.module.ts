import { Module } from '@nestjs/common';
import { TimelineModule } from './timeline/timeline.module';
import { OrganizationModule } from './organization/organization.module';
import { MediaModule } from './media/media.module';
import { DocumentsModule } from './documents/documents.module';
import { VideosModule } from './videos/videos.module';
import { TranslateModule } from './translate/translate.module';
import { BranchesModule } from './branches/branches.module';

@Module({
  imports: [
    TimelineModule,
    OrganizationModule,
    MediaModule,
    DocumentsModule,
    VideosModule,
    TranslateModule,
    BranchesModule,
  ],
})
export class ContentModule {}
