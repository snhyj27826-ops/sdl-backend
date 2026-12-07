import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { ALL_PERMISSIONS, grants, Permission, Role } from './roles.enum';

// Runs after JwtAuthGuard. The user's role and permissions come from the
// database on every request (see JwtStrategy), so taking a permission away
// takes effect at once, not when the login token expires.
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<
      (Permission | typeof ALL_PERMISSIONS)[]
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (!required) {
      return true;
    }
    const { user } = context.switchToHttp().getRequest();
    const held: string[] = user?.permissions ?? [];
    return user?.role === Role.Staff && required.every((p) => grants(held, p));
  }
}
