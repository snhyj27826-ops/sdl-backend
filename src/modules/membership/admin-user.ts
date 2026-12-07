import { UserDecorator } from '../../common/decorators/user.decorator';

// The logged-in admin, as set by JwtStrategy.
export interface AdminUser {
  userId: string;
  email: string;
  role: string;
  permissions: string[];
}

export const CurrentAdmin = UserDecorator;
