import { MatchKeys } from './member.schema';

export interface IdentifyingFields {
  embg?: string;
  email?: string;
  phoneNumber?: string;
  firstName?: string;
  lastName?: string;
  municipality?: string;
}

const collapse = (value: string | undefined) =>
  (value ?? '').trim().toLocaleLowerCase('mk').replace(/\s+/g, ' ');

export function normalizeEmbg(value?: string): string | undefined {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 13 ? digits : undefined;
}

export function normalizeEmail(value?: string): string | undefined {
  return collapse(value).replace(/\s/g, '') || undefined;
}

// "+389 70 123 456", "00389 70/123-456" and "070 123 456" all become
// "070123456". Numbers too short to be real are ignored.
export function normalizePhone(value?: string): string | undefined {
  let digits = (value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00389')) {
    digits = '0' + digits.slice(5);
  } else if (digits.startsWith('389')) {
    digits = '0' + digits.slice(3);
  }
  return digits.length >= 8 ? digits : undefined;
}

// Same first and last name in the same municipality. Weaker than the others,
// which is why matches are only ever flagged for review, never merged.
export function normalizeName(fields: IdentifyingFields): string | undefined {
  const first = collapse(fields.firstName);
  const last = collapse(fields.lastName);
  if (!first || !last) {
    return undefined;
  }
  return `${first}|${last}|${collapse(fields.municipality)}`;
}

export function buildMatchKeys(fields: IdentifyingFields): MatchKeys {
  return {
    embg: normalizeEmbg(fields.embg),
    email: normalizeEmail(fields.email),
    phone: normalizePhone(fields.phoneNumber),
    name: normalizeName(fields),
  };
}

const KEY_ORDER: (keyof MatchKeys)[] = ['embg', 'email', 'phone', 'name'];

// Mongo filter matching any member that shares at least one key.
export function matchKeysFilter(keys: MatchKeys) {
  const or = KEY_ORDER.filter((key) => keys[key]).map((key) => ({
    [`match.${key}`]: keys[key],
  }));
  return or.length ? { $or: or } : null;
}

// Which keys two members share, strongest first.
export function matchReasons(a: MatchKeys, b: MatchKeys): string[] {
  return KEY_ORDER.filter((key) => a?.[key] && a[key] === b?.[key]);
}
