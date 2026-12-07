import {
  Body,
  Controller,
  HttpCode,
  Ip,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { StaffInvitesService } from './staff-invites.service';

class InviteTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token: string;
}

export class AcceptInviteDto extends InviteTokenDto {
  // Same rules as changing the password in sdl-admin.
  @IsString()
  @MinLength(10)
  @MaxLength(200)
  password: string;
}

// Public: the page an invitation link opens. The token travels in the body,
// never in a URL, so it is not written to access logs.
@Controller('auth/invite')
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
export class InviteController {
  constructor(private readonly invites: StaffInvitesService) {}

  @Post('check')
  @HttpCode(200)
  check(@Body() dto: InviteTokenDto) {
    return this.invites.check(dto.token);
  }

  @Post('accept')
  @HttpCode(200)
  accept(@Body() dto: AcceptInviteDto, @Ip() ip?: string) {
    return this.invites.accept(dto.token, dto.password, ip);
  }
}
