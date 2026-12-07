import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { VideosAdminController, VideosController } from './videos.controller';
import { Video, VideoSchema } from './video.schema';
import { VideosService } from './videos.service';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Video.name, schema: VideoSchema }]),
  ],
  controllers: [VideosController, VideosAdminController],
  providers: [VideosService],
})
export class VideosModule {}
