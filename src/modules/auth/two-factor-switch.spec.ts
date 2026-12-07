import { isTwoFactorDisabled } from './two-factor-switch';

describe('isTwoFactorDisabled', () => {
  it('is off only when asked for in development', () => {
    expect(isTwoFactorDisabled({})).toBe(false);
    expect(
      isTwoFactorDisabled({
        TWO_FACTOR_DISABLED: 'true',
        NODE_ENV: 'development',
      }),
    ).toBe(true);
    expect(
      isTwoFactorDisabled({
        TWO_FACTOR_DISABLED: '1',
        NODE_ENV: 'development',
      }),
    ).toBe(false);
    expect(
      isTwoFactorDisabled({
        TWO_FACTOR_DISABLED: 'false',
        NODE_ENV: 'development',
      }),
    ).toBe(false);
  });

  it('stays on whenever NODE_ENV is not "development"', () => {
    for (const NODE_ENV of [undefined, '', 'production', 'prod', 'test']) {
      expect(
        isTwoFactorDisabled({ TWO_FACTOR_DISABLED: 'true', NODE_ENV }),
      ).toBe(false);
    }
  });
});
