import { resolveCyrillicNames } from './cyrillic-names';

describe('resolveCyrillicNames', () => {
  it('derives Cyrillic names when the client sent none', () => {
    expect(
      resolveCyrillicNames({
        firstName: 'Bojan',
        fathersName: 'Zarko',
        lastName: 'Antic',
      }),
    ).toEqual({
      firstNameCyrillic: 'Бојан',
      fathersNameCyrillic: 'Жарко',
      lastNameCyrillic: 'Антиќ',
    });
  });

  it('keeps what the applicant confirmed or corrected', () => {
    expect(
      resolveCyrillicNames({
        firstName: 'Bojan',
        lastName: 'Antic',
        lastNameCyrillic: ' Антиц ',
      }),
    ).toEqual({
      firstNameCyrillic: 'Бојан',
      fathersNameCyrillic: '',
      lastNameCyrillic: 'Антиц',
    });
  });

  it('falls back when the confirmed value is blank', () => {
    expect(
      resolveCyrillicNames({ lastName: 'Petrovic', lastNameCyrillic: '  ' })
        .lastNameCyrillic,
    ).toBe('Петровиќ');
  });

  it('leaves Cyrillic input as it is', () => {
    expect(
      resolveCyrillicNames({ firstName: 'Јован', lastName: 'Петровиќ' }),
    ).toEqual({
      firstNameCyrillic: 'Јован',
      fathersNameCyrillic: '',
      lastNameCyrillic: 'Петровиќ',
    });
  });
});
