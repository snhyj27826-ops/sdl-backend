import {
  buildMatchKeys,
  matchKeysFilter,
  matchReasons,
  normalizeEmail,
  normalizeEmbg,
  normalizeName,
  normalizePhone,
} from './member-matching';

describe('member matching', () => {
  it('keeps only complete 13-digit EMBGs', () => {
    expect(normalizeEmbg(' 0101990 450001 ')).toBe('0101990450001');
    expect(normalizeEmbg('123')).toBeUndefined();
    expect(normalizeEmbg(undefined)).toBeUndefined();
  });

  it('lowercases emails and drops spaces', () => {
    expect(normalizeEmail(' Ana@Example.COM ')).toBe('ana@example.com');
    expect(normalizeEmail('')).toBeUndefined();
  });

  it.each([
    ['+389 70 123 456', '070123456'],
    ['00389 70/123-456', '070123456'],
    ['389 70 123 456', '070123456'],
    ['070 123 456', '070123456'],
  ])('normalizes the phone %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('ignores phone numbers too short to be real', () => {
    expect(normalizePhone('123')).toBeUndefined();
    expect(normalizePhone(undefined)).toBeUndefined();
  });

  it('builds a name key from first name, last name and municipality', () => {
    expect(
      normalizeName({
        firstName: ' Ана ',
        lastName: 'Петрова',
        municipality: 'Карпош',
      }),
    ).toBe('ана|петрова|карпош');
    expect(normalizeName({ firstName: 'Ана', lastName: 'Ли' })).toBe('ана|ли|');
    expect(normalizeName({ firstName: 'Ана' })).toBeUndefined();
  });

  it('builds all keys and a filter matching any of them', () => {
    const keys = buildMatchKeys({
      embg: '0101990450001',
      email: 'a@b.mk',
      phoneNumber: '070123456',
      firstName: 'Ана',
      lastName: 'Петрова',
    });
    expect(matchKeysFilter(keys)).toEqual({
      $or: [
        { 'match.embg': '0101990450001' },
        { 'match.email': 'a@b.mk' },
        { 'match.phone': '070123456' },
        { 'match.name': 'ана|петрова|' },
      ],
    });
    expect(matchKeysFilter({})).toBeNull();
  });

  it('lists shared keys strongest first', () => {
    expect(
      matchReasons(
        { email: 'a@b.mk', embg: '1', phone: '2' },
        { email: 'a@b.mk', embg: '1', phone: '3' },
      ),
    ).toEqual(['embg', 'email']);
    expect(matchReasons(undefined, { email: 'x' })).toEqual([]);
  });
});
