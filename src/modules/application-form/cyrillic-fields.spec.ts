import { resolveCyrillicFields } from './cyrillic-fields';

describe('resolveCyrillicFields', () => {
  it('derives every Cyrillic field when the client sent none', () => {
    expect(
      resolveCyrillicFields({
        firstName: 'Bojan',
        fathersName: 'Zarko',
        lastName: 'Antic',
        address: 'Goce Delcev 12',
        municipality: 'Cair',
        education: 'Sredno strucno',
        profession: 'Vozac',
        employer: 'Opstina Cair',
        workPosition: 'Sef',
        employerCompanyName: 'ABC DOOEL',
        nameDay: 'Gjurgjovden',
      }),
    ).toEqual({
      firstNameCyrillic: 'Бојан',
      fathersNameCyrillic: 'Жарко',
      lastNameCyrillic: 'Антиќ',
      addressCyrillic: 'Гоце Делчев 12',
      municipalityCyrillic: 'Чаир',
      educationCyrillic: 'Средно стручно',
      professionCyrillic: 'Возач',
      employerCyrillic: 'Општина Чаир',
      workPositionCyrillic: 'Шеф',
      employerCompanyNameCyrillic: 'АБЦ ДООЕЛ',
      nameDayCyrillic: 'Ѓурѓовден',
    });
  });

  it('keeps what the applicant confirmed or corrected', () => {
    const result = resolveCyrillicFields({
      lastName: 'Antic',
      lastNameCyrillic: ' Антиц ',
      employerCompanyName: 'Microsoft',
      employerCompanyNameCyrillic: 'Microsoft',
    });

    expect(result.lastNameCyrillic).toBe('Антиц');
    expect(result.employerCompanyNameCyrillic).toBe('Microsoft');
  });

  it('falls back when the confirmed value is blank', () => {
    expect(
      resolveCyrillicFields({ lastName: 'Petrovic', lastNameCyrillic: '  ' })
        .lastNameCyrillic,
    ).toBe('Петровиќ');
  });

  it('leaves Cyrillic input and missing fields as they are', () => {
    const result = resolveCyrillicFields({
      firstName: 'Јован',
      address: 'ул. Партизанска 1',
    });

    expect(result.firstNameCyrillic).toBe('Јован');
    expect(result.addressCyrillic).toBe('ул. Партизанска 1');
    expect(result.employerCyrillic).toBe('');
  });
});
