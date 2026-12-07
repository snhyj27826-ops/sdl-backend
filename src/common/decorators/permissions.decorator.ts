import { SetMetadata } from '@nestjs/common';
import { ALL_PERMISSIONS, Permission } from '../../modules/auth/roles.enum';

export const PERMISSIONS_KEY = 'permissions';

// Staff only, and only those who hold every permission listed. `all` here
// means the owner level itself, not any one area.
export const RequirePermissions = (
  ...permissions: (Permission | typeof ALL_PERMISSIONS)[]
) => SetMetadata(PERMISSIONS_KEY, permissions);
