import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { Injectable } from '@nestjs/common';
import { UserService } from '../user/user.service';
import { scopeOf } from './municipality-scope';
import { sessionVersion } from './sessions';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly userService: UserService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    // Only login tokens: they name the user and have no special purpose.
    if (!payload?.username || payload.purpose) {
      return null;
    }
    const user = await this.userService.findOne(payload.username);
    // A turned-off account loses its open sessions at once.
    if (!user || user.disabledAt) {
      return null;
    }
    // Signed out, or the password or 2FA was reset, after this token was
    // issued.
    if ((payload.sv ?? 0) !== sessionVersion(user)) {
      return null;
    }
    // Role and permissions are read from the database, not the token, so a
    // change applies to the next request.
    return {
      userId: payload.sub,
      email: payload.username,
      role: user.role,
      permissions: user.permissions ?? [],
      scope: scopeOf(user),
    };
  }
}
