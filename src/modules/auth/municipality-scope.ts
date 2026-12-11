import { ForbiddenException } from '@nestjs/common';
import { ALL_PERMISSIONS } from './roles.enum';

// Which municipalities' members (and volunteers) a staff account may see.
// Owners (permission `all`) and accounts set to "all municipalities" see
// everyone; everybody else sees only the municipalities an owner assigned.
// An account with none assigned sees nobody.
// `municipalities` is empty when `all` is true.
export interface MunicipalityScope {
  all: boolean;
  municipalities: string[];
}

// For the system itself (website sync, paper scans, merges).
export const EVERY_MUNICIPALITY: MunicipalityScope = {
  all: true,
  municipalities: [],
};

export interface ScopedAccount {
  permissions?: string[];
  allMunicipalities?: boolean;
  assignedMunicipalities?: string[];
}

export function scopeOf(user: ScopedAccount): MunicipalityScope {
  if (user.permissions?.includes(ALL_PERMISSIONS) || user.allMunicipalities) {
    return { all: true, municipalities: [] };
  }
  return { all: false, municipalities: user.assignedMunicipalities ?? [] };
}

// A filter on `field` (a municipality code) that keeps only records the
// scope may see. Records without a municipality are seen by `all` only.
export function scopeFilter(
  scope: MunicipalityScope,
  field = 'municipalityCode',
): Record<string, unknown> {
  return scope.all ? {} : { [field]: { $in: scope.municipalities } };
}

export function inScope(
  scope: MunicipalityScope,
  code: string | null | undefined,
): boolean {
  return scope.all || (!!code && scope.municipalities.includes(code));
}

// For screens that span municipalities (duplicates, paper scans, the
// website sync): only staff who see every municipality.
export function requireAllMunicipalities(scope: MunicipalityScope) {
  if (!scope.all) {
    throw new ForbiddenException({
      reason: 'all-municipalities',
      message: 'Only staff who see every municipality can do this.',
    });
  }
}
