import { isValidObjectId } from 'mongoose';

// Comparing a record before and after a change, for the audit log.

export type Plain = Record<string, unknown>;
export type AuditValue = string | number | boolean | null;

export interface FieldChange {
  field: string;
  from: AuditValue;
  to: AuditValue;
}

// Never worth reporting: Mongo's own bookkeeping.
const ALWAYS_SKIPPED = ['_id', '__v', 'createdAt', 'updatedAt'];

// Long texts (a biography) are shortened in the log.
export const MAX_VALUE_LENGTH = 200;

function isPlainObject(value: unknown): value is Plain {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

// ObjectIds and Dates as text, so values compare and store simply.
function normalize(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, normalize(inner)]),
    );
  }
  if (value !== null && typeof value === 'object' && isValidObjectId(value)) {
    return String(value);
  }
  return value;
}

// Nested plain objects become dotted paths: { title: { mk } } -> 'title.mk'.
// Arrays stay whole.
export function flatten(
  doc: Plain | null | undefined,
  skip: readonly string[] = [],
): Map<string, unknown> {
  const ignored = new Set([...ALWAYS_SKIPPED, ...skip]);
  const out = new Map<string, unknown>();
  const walk = (value: Plain, prefix: string) => {
    for (const [key, inner] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (ignored.has(path) || ignored.has(key)) {
        continue;
      }
      if (isPlainObject(inner)) {
        walk(inner, path);
      } else {
        out.set(path, normalize(inner));
      }
    }
  };
  if (doc) {
    walk(doc, '');
  }
  return out;
}

export function displayValue(value: unknown): AuditValue {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > MAX_VALUE_LENGTH
    ? `${text.slice(0, MAX_VALUE_LENGTH)}…`
    : text;
}

// The fields that differ, in alphabetical order. A field that is empty on
// both sides is not a change.
export function diff(
  before: Plain | null | undefined,
  after: Plain | null | undefined,
  skip: readonly string[] = [],
): FieldChange[] {
  const a = flatten(before, skip);
  const b = flatten(after, skip);
  const fields = [...new Set([...a.keys(), ...b.keys()])].sort();
  return fields
    .map((field) => ({
      field,
      from: displayValue(a.get(field)),
      to: displayValue(b.get(field)),
    }))
    .filter(
      (change) =>
        JSON.stringify(normalize(a.get(change.field)) ?? null) !==
          JSON.stringify(normalize(b.get(change.field)) ?? null) &&
        !(change.from === null && change.to === null),
    );
}
