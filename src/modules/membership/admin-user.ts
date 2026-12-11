import { UserDecorator } from '../../common/decorators/user.decorator';
import { MunicipalityScope } from '../auth/municipality-scope';

// The logged-in admin, as set by JwtStrategy.
export interface AdminUser {
  userId: string;
  email: string;
  role: string;
  permissions: string[];
  // Read from the database on every request, like the permissions.
  scope: MunicipalityScope;
}

export const CurrentAdmin = UserDecorator;
