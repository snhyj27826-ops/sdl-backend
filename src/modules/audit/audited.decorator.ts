import { SetMetadata } from '@nestjs/common';
import { Plain } from './audit-diff';
import { AuditArea } from './audit.schema';

export const AUDIT_KEY = 'audit';

export interface AuditContext {
  params: Record<string, string>;
  // What the endpoint returned.
  result: any;
  before: Plain | null;
  after: Plain | null;
  // Reads another record, e.g. the member a duplicate was dismissed against.
  load: (model: string, id: string) => Promise<Plain | null>;
}

export interface AuditOptions {
  area: AuditArea;
  action: string;
  // Mongoose model of the record, read before and after the change.
  model?: string;
  // Where the record's id comes from: the :id route parameter (default),
  // the `_id` of what the endpoint returns (create), or the signed-in admin.
  target?: 'param' | 'result' | 'self';
  label?: (record: Plain) => unknown;
  // Keep old and new values, not only field names. Public content only:
  // never for members or staff accounts.
  values?: boolean;
  // Fields not worth reporting (derived or internal).
  skip?: string[];
  meta?: (
    context: AuditContext,
  ) =>
    | Record<string, string | number | undefined>
    | undefined
    | Promise<Record<string, string | number | undefined> | undefined>;
}

// Writes an audit entry after the endpoint succeeds. A failed request
// changes nothing and is not logged.
export const Audited = (options: AuditOptions) =>
  SetMetadata(AUDIT_KEY, options);
