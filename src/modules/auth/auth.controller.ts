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
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { Role } from './roles.enum';
import { TwoFactorService } from './two-factor.service';
import { isTwoFactorDisabled } from './two-factor-switch';

class LoginDto {
  email: string;
  password: string;
}

class RegisterDto {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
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

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
    private readonly audit: AuditService,
  ) {}

  @Post('register')
  async register(
    @Body() registerDto: RegisterDto,
  ): Promise<{ accessToken: string }> {
    return this.authService.register(registerDto);
  }

  @Post('login')
  async login(@Body() loginDto: LoginDto, @Ip() ip?: string) {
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

  @Get('/profile')
  @UseGuards(JwtAuthGuard)
  async profile(@Request() req) {
    return req.user;
  }
}
