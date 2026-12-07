import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import {
  CreateVideoDto,
  ListVideosQueryDto,
  UpdateVideoDto,
} from './dto/video.dto';
import { VideosService } from './videos.service';
import { Audited } from '../../audit/audited.decorator';

const validate = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

// Public: the website's home page and Videos page.
@Controller('videos')
@UsePipes(validate)
export class VideosController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  list(@Query() query: ListVideosQueryDto) {
    return this.videos.list(query);
  }
}

// sdl-admin: staff with the `videos` permission.
@Controller('admin/videos')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Videos)
@UsePipes(validate)
export class VideosAdminController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  findAll() {
    return this.videos.findAll();
  }

  @Post()
  @Audited({
    area: 'videos',
    action: 'create',
    model: 'Video',
    target: 'result',
    label: (record) => record.title,
    values: true,
  })
  create(@Body() dto: CreateVideoDto) {
    return this.videos.create(dto);
  }

  @Patch(':id')
  @Audited({
    area: 'videos',
    action: 'update',
    model: 'Video',
    label: (record) => record.title,
    values: true,
  })
  update(@Param('id') id: string, @Body() dto: UpdateVideoDto) {
    return this.videos.update(id, dto);
  }

  @Delete(':id')
  @Audited({
    area: 'videos',
    action: 'delete',
    model: 'Video',
    label: (record) => record.title,
    values: true,
  })
  remove(@Param('id') id: string) {
    return this.videos.remove(id);
  }
}
