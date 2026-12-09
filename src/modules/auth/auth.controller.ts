import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Post,
  Request,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { Role } from './roles.enum';
import { TwoFactorService } from './two-factor.service';
import { isTwoFactorDisabled } from './two-factor-switch';

class LoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(320)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  password: string;
}

class RegisterDto extends LoginDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nationality?: string;
}

class TwoFactorSetupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challengeToken: string;
}

class TwoFactorVerifyDto extends TwoFactorSetupDto {
  @IsString()
  @MaxLength(20)
  code: string;
}

class StepUpDto {
  @IsString()
  @MaxLength(20)
  code: string;
}

const validate = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

// Sign-in and registration come from sdl-admin and the website: a missing or
// malformed body is a 400, and unknown fields are dropped rather than refused,
// so an extra field in either app cannot break signing in.
const validateCredentials = new ValidationPipe({ whitelist: true });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
    private readonly audit: AuditService,
  ) {}

  @Post('register')
  async register(
    @Body(validateCredentials) registerDto: RegisterDto,
  ): Promise<{ accessToken: string }> {
    return this.authService.register(registerDto);
  }

  @Post('login')
  async login(
    @Body(validateCredentials) loginDto: LoginDto,
    @Ip() ip?: string,
  ) {
    let user: Awaited<ReturnType<AuthService['validateUser']>>;
    try {
      user = await this.authService.validateUser(
        loginDto.email,
        loginDto.password,
      );
    } catch (error) {
      const staff = await this.authService.findStaff(loginDto.email);
      if (staff) {
        await this.audit.record({
          area: 'sign-in',
          action: staff.disabledAt ? 'disabled-account' : 'wrong-password',
          actorId: String(staff._id),
          actorEmail: staff.email,
          ip,
        });
      }
      throw error;
    }

    // Staff accounts reach personal data or the public website, so they
    // also need a code from their authenticator app. The password alone only
    // gets a challenge.
    if (user.role === Role.Staff && !isTwoFactorDisabled()) {
      // validateUser returns the plain document, which includes _id.
      return this.twoFactorService.challenge(
        user as typeof user & { _id: string },
      );
    }
    if (user.role === Role.Staff) {
      const { _id } = user as typeof user & { _id: unknown };
      await this.audit.record({
        area: 'sign-in',
        action: 'signed-in',
        actorId: String(_id),
        actorEmail: user.email,
        ip,
      });
    }
    return this.authService.login(user);
  }

  @Post('2fa/setup')
  @HttpCode(200)
  setupTwoFactor(@Body(validate) dto: TwoFactorSetupDto) {
    return this.twoFactorService.setup(dto.challengeToken);
  }

  @Post('2fa/verify')
  @HttpCode(200)
  verifyTwoFactor(@Body(validate) dto: TwoFactorVerifyDto, @Ip() ip?: string) {
    return this.twoFactorService.verify(dto.challengeToken, dto.code, ip);
  }

  // A fresh code from a signed-in admin, for changes that need one (see
  // StepUpGuard).
  @Post('2fa/step-up')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  stepUp(
    @Body(validate) dto: StepUpDto,
    @Request() req: { user: { userId: string } },
    @Ip() ip?: string,
  ) {
    return this.twoFactorService.stepUp(req.user.userId, dto.code, ip);
  }

  // Signing out ends every open session of the account, this one included,
  // so a copied token stops working at once instead of after 10 minutes.
  @Post('logout')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async logout(
    @Request() req: { user: { userId: string; email: string; role: string } },
    @Ip() ip?: string,
  ): Promise<void> {
    await this.authService.endSessions(req.user.userId);
    if (req.user.role === Role.Staff) {
      await this.audit.record({
        area: 'sign-in',
        action: 'signed-out',
        actorId: req.user.userId,
        actorEmail: req.user.email,
        ip,
      });
    }
  }

  @Get('/profile')
  @UseGuards(JwtAuthGuard)
  async profile(@Request() req) {
    return req.user;
  }
}
