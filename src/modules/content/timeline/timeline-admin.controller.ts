import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator';
import { Audited } from '../../audit/audited.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import { UploadedPhoto } from '../organization/member-photos';
import {
  AdminTimelineEventDto,
  UpdateAdminTimelineEventDto,
} from './dto/admin-timeline-event.dto';
import { MAX_IMAGE_BYTES } from './timeline-images';
import { TimelineAdminService } from './timeline-admin.service';

// No storage option: the image is kept in memory until it is checked.
const imageUpload = FileInterceptor('image', {
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  defParamCharset: 'utf8',
});

const label = (record: Record<string, unknown>) =>
  (record.title as { mk?: string })?.mk;

// sdl-admin: staff with the `history` permission.
@Controller('admin/history')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.History)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class TimelineAdminController {
  constructor(private readonly events: TimelineAdminService) {}

  @Get()
  findAll() {
    return this.events.findAll();
  }

  // The image, also while the entry is hidden from the website.
  @Get(':id/image')
  image(@Param('id') id: string) {
    return this.events.image(id);
  }

  @Post()
  @Audited({
    area: 'history',
    action: 'create',
    model: 'TimelineEvent',
    target: 'result',
    label,
    values: true,
  })
  @UseInterceptors(imageUpload)
  create(
    @Body() dto: AdminTimelineEventDto,
    @UploadedFile() image?: UploadedPhoto,
  ) {
    return this.events.create(dto, image);
  }

  @Patch(':id')
  @Audited({
    area: 'history',
    action: 'update',
    model: 'TimelineEvent',
    label,
    values: true,
  })
  @UseInterceptors(imageUpload)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAdminTimelineEventDto,
    @UploadedFile() image?: UploadedPhoto,
  ) {
    return this.events.update(id, dto, image);
  }

  @Delete(':id')
  @Audited({
    area: 'history',
    action: 'delete',
    model: 'TimelineEvent',
    label,
    values: true,
  })
  remove(@Param('id') id: string) {
    return this.events.remove(id);
  }
}
