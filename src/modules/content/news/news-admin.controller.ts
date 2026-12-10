import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator';
import { Audited } from '../../audit/audited.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import {
  GalleryOrderDto,
  NewsArticleDto,
  UpdateNewsArticleDto,
} from './news.dto';
import { NewsAdminService } from './news-admin.service';
import { MAX_FILES, MAX_UPLOAD_BYTES, UploadedImage } from './news-images';

// No storage option: pictures stay in memory until they are checked and
// resized.
const coverUpload = FileInterceptor('image', {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});
const galleryUpload = FilesInterceptor('images', MAX_FILES, {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_FILES },
});

const label = (record: Record<string, unknown>) =>
  (record.title as { mk?: string })?.mk;
const audit = (action: string, target?: 'result') => ({
  area: 'news' as const,
  action,
  model: 'NewsArticle',
  label,
  values: true,
  // Paths and sizes of picture files say nothing a person can review.
  skip: ['updatedAt'],
  ...(target ? { target } : {}),
});

// sdl-admin: staff with the `news` permission.
@Controller('admin/news')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.News)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class NewsAdminController {
  constructor(private readonly news: NewsAdminService) {}

  @Get()
  findAll() {
    return this.news.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.news.findOne(id);
  }

  // A picture, also while the article is unpublished; ?size=thumb for the
  // small one.
  @Get(':id/images/:imageId')
  image(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Query('size') size?: string,
  ) {
    return this.news.image(id, imageId, size === 'thumb');
  }

  @Post()
  @Audited(audit('create', 'result'))
  create(@Body() dto: NewsArticleDto) {
    return this.news.create(dto);
  }

  @Patch(':id')
  @Audited(audit('update'))
  update(@Param('id') id: string, @Body() dto: UpdateNewsArticleDto) {
    return this.news.update(id, dto);
  }

  @Delete(':id')
  @Audited(audit('delete'))
  remove(@Param('id') id: string) {
    return this.news.remove(id);
  }

  @Put(':id/cover')
  @Audited(audit('set-cover'))
  @UseInterceptors(coverUpload)
  setCover(@Param('id') id: string, @UploadedFile() image: UploadedImage) {
    return this.news.setCover(id, image);
  }

  @Delete(':id/cover')
  @Audited(audit('remove-cover'))
  removeCover(@Param('id') id: string) {
    return this.news.removeCover(id);
  }

  @Post(':id/gallery')
  @Audited(audit('add-pictures'))
  @UseInterceptors(galleryUpload)
  addToGallery(
    @Param('id') id: string,
    @UploadedFiles() images: UploadedImage[],
  ) {
    return this.news.addToGallery(id, images);
  }

  @Put(':id/gallery/order')
  @Audited(audit('order-pictures'))
  orderGallery(@Param('id') id: string, @Body() dto: GalleryOrderDto) {
    return this.news.orderGallery(id, dto.ids);
  }

  @Delete(':id/gallery/:imageId')
  @Audited(audit('remove-picture'))
  removeFromGallery(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
  ) {
    return this.news.removeFromGallery(id, imageId);
  }
}
