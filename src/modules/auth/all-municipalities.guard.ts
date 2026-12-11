import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AdminUser } from '../membership/admin-user';
import { requireAllMunicipalities } from './municipality-scope';

// For screens that span municipalities: duplicates, paper scans, the
// website sync. Runs after JwtAuthGuard, which sets `request.user`.
@Injectable()
export class AllMunicipalitiesGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest().user as
      AdminUser | undefined;
    requireAllMunicipalities(user?.scope ?? { all: false, municipalities: [] });
    return true;
  }
}
