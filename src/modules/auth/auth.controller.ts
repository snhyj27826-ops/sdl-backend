import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Request,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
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

const validate = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
  ) {}

  @Post('register')
  async register(
    @Body() registerDto: RegisterDto,
  ): Promise<{ accessToken: string }> {
    return this.authService.register(registerDto);
  }

  @Post('login')
  async login(@Body() loginDto: LoginDto) {
    const user = await this.authService.validateUser(
      loginDto.email,
      loginDto.password,
    );

    // Staff accounts reach personal data or the public website, so they
    // also need a code from their authenticator app. The password alone only
    // gets a challenge.
    if (user.role === Role.Staff && !isTwoFactorDisabled()) {
      // validateUser returns the plain document, which includes _id.
      return this.twoFactorService.challenge(
        user as typeof user & { _id: string },
      );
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
  verifyTwoFactor(@Body(validate) dto: TwoFactorVerifyDto) {
    return this.twoFactorService.verify(dto.challengeToken, dto.code);
  }

  @Get('/profile')
  @UseGuards(JwtAuthGuard)
  async profile(@Request() req) {
    return req.user;
  }
}
