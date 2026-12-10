import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FindNewsDto, LocaleDto } from './news.dto';
import { NewsService } from './news.service';

// The website's news pages. Only published articles.
@Controller('news')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Get()
  findPublished(@Query() query: FindNewsDto) {
    return this.news.findPublished(query);
  }

  @Get(':slug')
  async findBySlug(@Param('slug') slug: string, @Query() query: LocaleDto) {
    const article = await this.news.findBySlug(slug, query.locale);
    if (!article) throw new NotFoundException('Article not found');
    return article;
  }
}
