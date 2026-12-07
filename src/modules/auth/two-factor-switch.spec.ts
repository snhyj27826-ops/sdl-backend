import { isTwoFactorDisabled } from './two-factor-switch';

describe('isTwoFactorDisabled', () => {
  it('is off only when asked for, and never in production', () => {
    expect(isTwoFactorDisabled({})).toBe(false);
    expect(isTwoFactorDisabled({ TWO_FACTOR_DISABLED: 'true' })).toBe(true);
    expect(
      isTwoFactorDisabled({
        TWO_FACTOR_DISABLED: 'true',
        NODE_ENV: 'development',
      }),
    ).toBe(true);
    expect(
      isTwoFactorDisabled({
        TWO_FACTOR_DISABLED: 'true',
        NODE_ENV: 'production',
      }),
    ).toBe(false);
    expect(isTwoFactorDisabled({ TWO_FACTOR_DISABLED: '1' })).toBe(false);
    expect(isTwoFactorDisabled({ TWO_FACTOR_DISABLED: 'false' })).toBe(false);
  });
});
