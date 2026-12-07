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
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/permissions.guard';
import { Permission } from '../../auth/roles.enum';
import {
  AdminOrganizationMemberDto,
  UpdateAdminOrganizationMemberDto,
} from './dto/admin-organization-member.dto';
import { MAX_PHOTO_BYTES, UploadedPhoto } from './member-photos';
import { OrganizationAdminService } from './organization-admin.service';
import { Audited } from '../../audit/audited.decorator';

// No storage option: the photo is kept in memory until it is checked.
const photoUpload = FileInterceptor('photo', {
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  defParamCharset: 'utf8',
});

// sdl-admin: staff with the `organization` permission.
@Controller('admin/organization')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Organization)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class OrganizationAdminController {
  constructor(private readonly members: OrganizationAdminService) {}

  @Get()
  findAll() {
    return this.members.findAll();
  }
  // The photo, also while the official is hidden from the website.
  @Get(':id/photo')
  photo(@Param('id') id: string) {
    return this.members.photo(id);
  }

  @Post()
  @Audited({
    area: 'organization',
    action: 'create',
    model: 'OrganizationMember',
    target: 'result',
    label: (record) => (record.fullName as { mk?: string })?.mk,
    values: true,
  })
  @UseInterceptors(photoUpload)
  create(
    @Body() dto: AdminOrganizationMemberDto,
    @UploadedFile() photo?: UploadedPhoto,
  ) {
    return this.members.create(dto, photo);
  }

  @Patch(':id')
  @Audited({
    area: 'organization',
    action: 'update',
    model: 'OrganizationMember',
    label: (record) => (record.fullName as { mk?: string })?.mk,
    values: true,
  })
  @UseInterceptors(photoUpload)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAdminOrganizationMemberDto,
    @UploadedFile() photo?: UploadedPhoto,
  ) {
    return this.members.update(id, dto, photo);
  }

  @Delete(':id')
  @Audited({
    area: 'organization',
    action: 'delete',
    model: 'OrganizationMember',
    label: (record) => (record.fullName as { mk?: string })?.mk,
    values: true,
  })
  remove(@Param('id') id: string) {
    return this.members.remove(id);
  }
}
