import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TimelineAdminController } from './timeline-admin.controller';
import { TimelineAdminService } from './timeline-admin.service';
import { TimelineController } from './timeline.controller';
import { TimelineService } from './timeline.service';
import { TimelineEvent, TimelineEventSchema } from './timeline.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TimelineEvent.name, schema: TimelineEventSchema },
    ]),
  ],
  controllers: [TimelineController, TimelineAdminController],
  providers: [TimelineService, TimelineAdminService],
  exports: [TimelineService],
})
export class TimelineModule {}
