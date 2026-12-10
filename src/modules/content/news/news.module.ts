import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NewsAdminController } from './news-admin.controller';
import { NewsAdminService } from './news-admin.service';
import { NewsController } from './news.controller';
import { NewsArticle, NewsArticleSchema } from './news.schema';
import { NewsService } from './news.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NewsArticle.name, schema: NewsArticleSchema },
    ]),
  ],
  controllers: [NewsController, NewsAdminController],
  providers: [NewsService, NewsAdminService],
  exports: [NewsService, NewsAdminService],
})
export class NewsModule {}
