import { SetMetadata } from '@nestjs/common';
import { AccessAction } from './access.schema';

export const ACCESS_KEY = 'access';

export interface AccessContext {
  params: Record<string, string>;
  query: Record<string, unknown>;
  // What the endpoint returned.
  result: any;
  // Member numbers of the members matching a filter, e.g. the member a
  // website application belongs to.
  memberNumbers: (filter: Record<string, unknown>) => Promise<string[]>;
}

export interface AccessOptions {
  action: AccessAction | ((context: AccessContext) => AccessAction);
  members: (context: AccessContext) => string[] | Promise<string[]>;
  // The scanned form, for forms not yet saved as a member.
  scanId?: (context: AccessContext) => string | undefined;
}

// Writes an access-log entry after the endpoint succeeds. A request that
// failed showed nothing and is not logged.
export const Accessed = (options: AccessOptions) =>
  SetMetadata(ACCESS_KEY, options);

// Member numbers found in a list of member records, without gaps or repeats.
export function numbersOf(records: unknown): string[] {
  const list = Array.isArray(records) ? records : [];
  const numbers = list
    .map((record) => (record as { memberNumber?: unknown })?.memberNumber)
    .filter((n): n is string => typeof n === 'string' && n.length > 0);
  return [...new Set(numbers)];
}
