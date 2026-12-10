export enum Role {
  User = 'user',
  // Can sign in to sdl-admin. What they may do there is set by their
  // permissions. Created by hand on the server with
  // `node dist/cli/create-admin.js`; never through registration.
  Staff = 'staff',
}

// Areas of sdl-admin. A staff account holds a list of these.
export enum Permission {
  Members = 'members',
  Videos = 'videos',
  Documents = 'documents',
  Organization = 'organization',
  History = 'history',
  Volunteers = 'volunteers',
  Branches = 'branches',
  News = 'news',
}

export const PERMISSIONS = Object.values(Permission);

// The highest level: every area of sdl-admin, including ones added later.
export const ALL_PERMISSIONS = 'all';

export function isPermission(value: string): value is Permission {
  return PERMISSIONS.includes(value as Permission);
}

// Whether a list of held permissions grants `permission`. Asking for
// `all` is granted only to holders of `all`.
export function grants(
  held: readonly string[],
  permission: Permission | typeof ALL_PERMISSIONS,
) {
  return held.includes(ALL_PERMISSIONS) || held.includes(permission);
}
