import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Audited } from '../audit/audited.decorator';
import { Plain } from '../audit/audit-diff';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { ALL_PERMISSIONS } from '../auth/roles.enum';
import { StepUpGuard } from '../auth/step-up.guard';
import { AdminUser, CurrentAdmin } from '../membership/admin-user';
import {
  CreateStaffDto,
  SetMunicipalitiesDto,
  SetPermissionsDto,
} from './staff.dto';
import { StaffService } from './staff.service';

const email = (record: Plain) => record.email;
const municipalities = (record: Plain | null) =>
  record?.allMunicipalities
    ? 'all'
    : Array.isArray(record?.assignedMunicipalities)
      ? (record.assignedMunicipalities as string[]).join(', ')
      : undefined;
const permissions = (record: Plain | null) =>
  Array.isArray(record?.permissions)
    ? (record.permissions as string[]).join(', ')
    : undefined;

// sdl-admin: staff accounts, for owners (permission `all`) only. Every
// change also needs a fresh authenticator code (StepUpGuard).
@Controller('admin/staff')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(ALL_PERMISSIONS)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list(@CurrentAdmin() admin: AdminUser) {
    return this.staff.list(admin.userId);
  }

  @Post()
  @UseGuards(StepUpGuard)
  @Audited({
    area: 'staff',
    action: 'create',
    model: 'User',
    target: 'result',
    label: email,
    meta: ({ after }) => ({ permissions: permissions(after) }),
  })
  create(@CurrentAdmin() admin: AdminUser, @Body() dto: CreateStaffDto) {
    return this.staff.create(admin.userId, dto);
  }

  @Patch(':id/permissions')
  @UseGuards(StepUpGuard)
  @Audited({
    area: 'staff',
    action: 'permissions',
    model: 'User',
    label: email,
    meta: ({ before, after }) => ({
      from: permissions(before),
      to: permissions(after),
    }),
  })
  setPermissions(
    @CurrentAdmin() admin: AdminUser,
    @Param('id') id: string,
    @Body() dto: SetPermissionsDto,
  ) {
    return this.staff.setPermissions(admin.userId, id, dto.permissions);
  }

  @Patch(':id/municipalities')
  @UseGuards(StepUpGuard)
  @Audited({
    area: 'staff',
    action: 'municipalities',
    model: 'User',
    label: email,
    meta: ({ before, after }) => ({
      from: municipalities(before),
      to: municipalities(after),
    }),
  })
  setMunicipalities(
    @CurrentAdmin() admin: AdminUser,
    @Param('id') id: string,
    @Body() dto: SetMunicipalitiesDto,
  ) {
    return this.staff.setMunicipalities(
      admin.userId,
      id,
      dto.allMunicipalities,
      dto.municipalities,
    );
  }

  // A new emailed link to choose a password; the current one stops working.
  @Post(':id/invite')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @Audited({ area: 'staff', action: 'invite', model: 'User', label: email })
  sendInvite(@CurrentAdmin() admin: AdminUser, @Param('id') id: string) {
    return this.staff.sendInvite(admin.userId, id);
  }

  @Post(':id/reset-2fa')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @Audited({ area: 'staff', action: 'reset-2fa', model: 'User', label: email })
  resetTwoFactor(@CurrentAdmin() admin: AdminUser, @Param('id') id: string) {
    return this.staff.resetTwoFactor(admin.userId, id);
  }

  @Post(':id/disable')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @Audited({ area: 'staff', action: 'disable', model: 'User', label: email })
  disable(@CurrentAdmin() admin: AdminUser, @Param('id') id: string) {
    return this.staff.disable(admin.userId, id);
  }

  @Post(':id/enable')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @Audited({ area: 'staff', action: 'enable', model: 'User', label: email })
  enable(@CurrentAdmin() admin: AdminUser, @Param('id') id: string) {
    return this.staff.enable(admin.userId, id);
  }
}
