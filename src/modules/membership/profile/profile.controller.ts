import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Roles } from '../../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Role } from '../../auth/roles.enum';
import { RolesGuard } from '../../auth/roles.guard';
import { AdminUser, CurrentAdmin } from '../admin-user';
import { ChangePasswordDto, UpdateProfileDto } from './profile.dto';
import { ProfileService } from './profile.service';

// The signed-in staff member's own account. Open to all staff, whatever
// their permissions; sdl-admin reads the permissions from GET /admin/me.
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.Staff)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('me')
  me(@CurrentAdmin() admin: AdminUser) {
    return this.profile.get(admin.userId);
  }

  @Patch('me')
  updateMe(@CurrentAdmin() admin: AdminUser, @Body() dto: UpdateProfileDto) {
    return this.profile.update(admin.userId, dto);
  }

  @Post('me/password')
  @HttpCode(204)
  changePassword(
    @CurrentAdmin() admin: AdminUser,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.profile.changePassword(admin.userId, dto);
  }

  // Municipalities already on member records, suggested on the profile page.
  @Get('municipalities')
  municipalities() {
    return this.profile.municipalitySuggestions();
  }
}
