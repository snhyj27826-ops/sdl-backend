import { SetMetadata } from '@nestjs/common';
import { Permission } from '../../modules/auth/roles.enum';

export const PERMISSIONS_KEY = 'permissions';

// Staff only, and only those who hold every permission listed.
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
