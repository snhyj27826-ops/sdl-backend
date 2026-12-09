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
import { AuthService } from '../../auth/auth.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Role } from '../../auth/roles.enum';
import { RolesGuard } from '../../auth/roles.guard';
import { AdminUser, CurrentAdmin } from '../admin-user';
import { ChangePasswordDto, UpdateProfileDto } from './profile.dto';
import { ProfileService } from './profile.service';
import { Audited } from '../../audit/audited.decorator';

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
  constructor(
    private readonly profile: ProfileService,
    private readonly auth: AuthService,
  ) {}

  @Get('me')
  me(@CurrentAdmin() admin: AdminUser) {
    return this.profile.get(admin.userId);
  }

  @Patch('me')
  @Audited({
    area: 'account',
    action: 'update',
    model: 'User',
    target: 'self',
    skip: ['password', 'twoFactor', 'role', 'permissions'],
  })
  updateMe(@CurrentAdmin() admin: AdminUser, @Body() dto: UpdateProfileDto) {
    return this.profile.update(admin.userId, dto);
  }

  // Other sessions of the account end; this one gets a new token.
  @Post('me/password')
  @Audited({ area: 'account', action: 'password-changed', target: 'self' })
  @HttpCode(200)
  async changePassword(
    @CurrentAdmin() admin: AdminUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<{ accessToken: string }> {
    return this.auth.login(
      await this.profile.changePassword(admin.userId, dto),
    );
  }

  // Municipalities already on member records, suggested on the profile page.
  @Get('municipalities')
  municipalities() {
    return this.profile.municipalitySuggestions();
  }
}
