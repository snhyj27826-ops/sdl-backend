import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Accessed } from '../audit/accessed.decorator';
import { Audited } from '../audit/audited.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { Permission } from '../auth/roles.enum';
import { AdminUser, CurrentAdmin } from '../membership/admin-user';
import { CreateVolunteerDto, UpdateVolunteerDto } from './volunteer.dto';
import { VolunteersService } from './volunteers.service';

const validation = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

// The website's "Volunteer" form.
@Controller('volunteers')
@UsePipes(validation)
export class VolunteersController {
  constructor(private readonly volunteers: VolunteersService) {}

  @Post()
  create(@Body() dto: CreateVolunteerDto) {
    return this.volunteers.create(dto);
  }
}

// sdl-admin: staff with the `volunteers` permission, and of the sign-ups
// only those in their municipalities (admin.scope). Personal data, so the
// audit log keeps which fields changed, never their values.
@Controller('admin/volunteers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(Permission.Volunteers)
@UsePipes(validation)
export class VolunteersAdminController {
  constructor(private readonly volunteers: VolunteersService) {}

  @Get()
  @Accessed({ action: 'volunteers', members: () => [] })
  findAll(@CurrentAdmin() admin: AdminUser) {
    return this.volunteers.findAll(admin.scope);
  }

  @Patch(':id')
  @Audited({ area: 'volunteers', action: 'update', model: 'Volunteer' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVolunteerDto,
    @CurrentAdmin() admin: AdminUser,
  ) {
    return this.volunteers.update(id, dto, admin.scope);
  }

  @Delete(':id')
  @Audited({ area: 'volunteers', action: 'delete', model: 'Volunteer' })
  remove(@Param('id') id: string, @CurrentAdmin() admin: AdminUser) {
    return this.volunteers.remove(id, admin.scope);
  }
}
