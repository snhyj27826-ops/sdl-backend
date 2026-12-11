import {
  findMunicipality,
  matchMunicipality,
  MUNICIPALITIES,
  normalizePlace,
} from './municipalities';

describe('municipalities', () => {
  it('lists the 80 municipalities, ten of them in the City of Skopje', () => {
    expect(MUNICIPALITIES).toHaveLength(80);
    expect(new Set(MUNICIPALITIES.map((m) => m.code)).size).toBe(80);
    expect(MUNICIPALITIES.filter((m) => m.skopje)).toHaveLength(10);
  });

  it('has Serbian names', () => {
    expect(findMunicipality('gjorce-petrov')?.sr).toBe('Ђорче Петров');
    expect(findMunicipality('gevgelija')?.sr).toBe('Ђевђелија');
    expect(findMunicipality('kumanovo')?.sr).toBe('Куманово');
  });

  it('brings spellings together', () => {
    expect(normalizePlace('Ѓорче Петров')).toBe('gorce petrov');
    expect(normalizePlace('Gjorče Petrov')).toBe(
      normalizePlace('gjorce petrov'),
    );
    expect(normalizePlace('Општина Боговиње')).toBe(
      normalizePlace('Bogovinje'),
    );
  });

  it.each([
    ['Куманово', 'kumanovo'],
    ['kumanovo', 'kumanovo'],
    ['Општина Кичево', 'kicevo'],
    ['Kichevo', 'kicevo'],
    ['Шуто Оризари', 'suto-orizari'],
    ['Shuto Orizari', 'suto-orizari'],
    ['Кисела Вода, Скопје', 'kisela-voda'],
    ['Центар Жупа', 'centar-zupa'],
    ['Скопје - Центар', 'centar'],
    ['Маврово и Ростуше', 'mavrovo-rostuse'],
    ['Чешиново - Облешево', 'cesinovo-oblesevo'],
  ])('matches %s', (text, code) => {
    expect(matchMunicipality(text)?.code).toBe(code);
  });

  it.each(['Скопје', '', 'Белград', 'Битола Прилеп', 'ул. Илинденска 5'])(
    'does not guess for %j',
    (text) => {
      expect(matchMunicipality(text)).toBeUndefined();
    },
  );
});
