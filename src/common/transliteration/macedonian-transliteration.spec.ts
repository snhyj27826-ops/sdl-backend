/*
 * KEEP IN SYNC: duplicated verbatim in sdl-frontend (Jasmine/Karma) and
 * sdl-backend (Jest), so it only uses matchers both frameworks share.
 */

import {
  KNOWN_COMMON_WORDS,
  KNOWN_GIVEN_NAMES,
  KNOWN_SURNAME_STEMS,
  KNOWN_SURNAMES,
} from './macedonian-name-dictionary';
import {
  containsLatin,
  transliterateFirstName,
  transliterateFullName,
  transliterateLastName,
  transliterateMacedonian,
  suggestAlternatives,
  transliterateMacedonianDetailed,
} from './macedonian-transliteration';

type Case = [input: string, expected: string];

function expectEach(convert: (input: string) => string, cases: Case[]): void {
  for (const [input, expected] of cases) {
    it(`${input} -> ${expected}`, () => {
      expect(convert(input)).toBe(expected);
    });
  }
}

describe('Macedonian transliteration', () => {
  describe('required examples', () => {
    expectEach(transliterateFirstName, [
      ['Bojan', 'Бојан'],
      ['Cvetan', 'Цветан'],
      ['Djordje', 'Ѓорѓе'],
      ['Ljubica', 'Љубица'],
      ['Njegos', 'Његош'],
      ['Zarko', 'Жарко'],
      ['Saban', 'Шабан'],
    ]);
    expectEach(transliterateLastName, [
      ['Antic', 'Антиќ'],
      ['Jovanovic', 'Јовановиќ'],
      ['Petrovic', 'Петровиќ'],
      ['Markovic', 'Марковиќ'],
      ['Nikolic', 'Николиќ'],
      ['Milosevic', 'Милошевиќ'],
    ]);

    it('full name: Bojan Antic -> Бојан Антиќ', () => {
      expect(transliterateFullName('Bojan', 'Antic')).toBe('Бојан Антиќ');
    });
  });

  describe('standard Macedonian Latin mappings', () => {
    expectEach(transliterateMacedonian, [
      ['abvgde', 'абвгде'],
      ['zijklmnoprstufh', 'зијклмнопрстуфх'],
      ['c', 'ц'],
      ['ǵ ḱ ẑ', 'ѓ ќ ѕ'],
      ['Gjorgji Kjosev', 'Ѓорѓи Ќосев'],
    ]);
  });

  describe('Serbian/Croatian Latin with diacritics', () => {
    expectEach(transliterateMacedonian, [
      ['č ć đ š ž dž', 'ч ќ ѓ ш ж џ'],
      ['Č Ć Đ Š Ž DŽ Dž', 'Ч Ќ Ѓ Ш Ж Џ Џ'],
      ['Đorđe', 'Ѓорѓе'],
      ['Džafer', 'Џафер'],
      ['ǅemal ǈiljana ǋegoš', 'Џемал Љиљана Његош'],
    ]);
    expectEach(transliterateLastName, [
      ['Jovanović', 'Јовановиќ'],
      ['Đoković', 'Ѓоковиќ'],
      ['Šaković', 'Шаковиќ'],
    ]);

    it('accepts decomposed (NFD) input', () => {
      expect(transliterateLastName('Petrović')).toBe('Петровиќ');
      expect(transliterateFirstName('Žarko')).toBe('Жарко');
    });
  });

  describe('ASCII-only first names', () => {
    expectEach(transliterateFirstName, [
      ['Gjorgji', 'Ѓорѓи'],
      ['Kjiro', 'Ќиро'],
      ['Shaban', 'Шабан'],
      ['Zhivko', 'Живко'],
      ['Chedomir', 'Чедомир'],
      ['Ljupco', 'Љупчо'],
      ['Trajce', 'Трајче'],
      ['Dusan', 'Душан'],
      ['Sasa', 'Саша'],
      ['Snezana', 'Снежана'],
      ['Ognjen', 'Огњен'],
      ['Hristijan', 'Христијан'],
      ['Zoran', 'Зоран'],
      ['Goce', 'Гоце'],
      ['Ivica', 'Ивица'],
      ['Car', 'Цар'],
    ]);

    it('does not apply surname rules to first names', () => {
      expect(transliterateFirstName('Antic')).toBe('Антиц');
    });
  });

  describe('ASCII-only surnames', () => {
    expectEach(transliterateLastName, [
      ['Petrovski', 'Петровски'],
      ['Gjorgjievski', 'Ѓорѓиевски'],
      ['Shopov', 'Шопов'],
      ['Trajcevski', 'Трајчевски'],
      ['Trajcevska', 'Трајчевска'],
      ['Micevski', 'Мицевски'],
      ['Bozinovski', 'Божиновски'],
      ['Kovac', 'Ковач'],
      ['Kovacevic', 'Ковачевиќ'],
      ['Zivkovic', 'Живковиќ'],
      ['Cvetkovski', 'Цветковски'],
      ['Car', 'Цар'],
      ['Milosavljevic', 'Милосављевиќ'],
    ]);
  });

  describe('Serbian surname endings', () => {
    expectEach(transliterateLastName, [
      ['Ilic', 'Илиќ'],
      ['Lazarevic', 'Лазаревиќ'],
      ['Djordjevic', 'Ѓорѓевиќ'],
      ['Petrovich', 'Петровиќ'],
      ['Jovicevic', 'Јовичевиќ'],
      ['Milicevic', 'Миличевиќ'],
      ['Hadzic', 'Хаџиќ'],
      ['Bozic', 'Божиќ'],
    ]);

    it('needs at least two letters before -ic', () => {
      expect(transliterateLastName('Ic')).toBe('Иц');
      expect(transliterateLastName('Bic')).toBe('Биц');
    });

    it('can be switched off', () => {
      expect(transliterateLastName('Antic', { applySurnameRules: false })).toBe(
        'Антиц',
      );
    });
  });

  describe('ambiguous combinations', () => {
    it('dj defaults to ѓ and is reported', () => {
      const detailed = transliterateMacedonianDetailed('Djordje', {
        fieldType: 'firstName',
      });
      expect(detailed.result).toBe('Ѓорѓе');
      expect(detailed.ambiguities.length).toBe(1);
      expect(detailed.ambiguities[0].code).toBe('dj');
      expect(detailed.ambiguities[0].alternatives).toEqual(['дј']);
    });

    it('dj can be overridden to дј and is then not reported', () => {
      const detailed = transliterateMacedonianDetailed('Djordje', {
        fieldType: 'firstName',
        ambiguousMappings: { dj: 'дј' },
      });
      expect(detailed.result).toBe('Дјордје');
      expect(detailed.ambiguities.length).toBe(0);
    });

    it('dz defaults to џ before a vowel', () => {
      expect(transliterateFirstName('Dzafer')).toBe('Џафер');
      expect(transliterateLastName('Hadzievski')).toBe('Хаџиевски');
    });

    it('dz is ѕ before a consonant', () => {
      expect(transliterateFirstName('Dzvezdan')).toBe('Ѕвездан');
    });

    it('dz is ѕ when the input already uses diacritics', () => {
      expect(transliterateMacedonian('dzid džep')).toBe('ѕид џеп');
    });

    it('dzh is always џ', () => {
      expect(transliterateFirstName('Dzhemal')).toBe('Џемал');
    });

    it('dz can be overridden', () => {
      expect(
        transliterateFirstName('Dzole', { ambiguousMappings: { dz: 'ѕ' } }),
      ).toBe('Ѕоле');
      expect(
        transliterateLastName('Hadzic', { ambiguousMappings: { DZ: 'дз' } }),
      ).toBe('Хадзиќ');
    });

    it('c is ц except at the end of a surname', () => {
      expect(transliterateLastName('Cvetic')).toBe('Цветиќ');
      expect(
        transliterateLastName('Cvetic', { ambiguousMappings: { c: 'ч' } }),
      ).toBe('Чветиќ');
    });

    it('reports surname endings with the literal alternative', () => {
      const detailed = transliterateMacedonianDetailed('Antic', {
        fieldType: 'lastName',
      });
      expect(detailed.ambiguities).toEqual([
        {
          code: 'surnameEnding',
          source: 'Antic',
          chosen: 'Антиќ',
          alternatives: ['Антиц'],
        },
      ]);
    });

    it('reports dictionary guesses with the plain alternative', () => {
      const detailed = transliterateMacedonianDetailed('Zarko', {
        fieldType: 'firstName',
      });
      expect(detailed.ambiguities).toEqual([
        {
          code: 'knownName',
          source: 'Zarko',
          chosen: 'Жарко',
          alternatives: ['Зарко'],
        },
      ]);
    });

    it('reports letters Macedonian does not have', () => {
      const detailed = transliterateMacedonianDetailed('Maya', {
        fieldType: 'firstName',
      });
      expect(detailed.result).toBe('Маја');
      expect(detailed.ambiguities[0].code).toBe('foreignLetter');
    });

    it('reports nothing for unambiguous input', () => {
      expect(
        transliterateMacedonianDetailed('Bojan', { fieldType: 'firstName' })
          .ambiguities.length,
      ).toBe(0);
    });

    it('the dictionary can be disabled or extended', () => {
      expect(
        transliterateFirstName('Zarko', { useNameDictionary: false }),
      ).toBe('Зарко');
      expect(
        transliterateFirstName('Kirco', { knownNames: { kirco: 'Kirčo' } }),
      ).toBe('Кирчо');
      expect(
        transliterateFirstName('Goce', { knownNames: { goce: 'Гоце' } }),
      ).toBe('Гоце');
    });

    it('the generic mode skips name rules', () => {
      expect(transliterateMacedonian('Zarko Antic')).toBe('Зарко Антиц');
    });
  });

  describe('free-text form fields', () => {
    const text = (input: string) =>
      transliterateMacedonian(input, { fieldType: 'text' });

    expectEach(text, [
      ['Ul. Partizanska 12/3', 'Ул. Партизанска 12/3'],
      ['Goce Delcev bb', 'Гоце Делчев бб'],
      ['Blaze Koneski 4', 'Блаже Конески 4'],
      ['Cair', 'Чаир'],
      ['Suto Orizari', 'Шуто Оризари'],
      ['Gjorce Petrov', 'Ѓорче Петров'],
      ['Stip', 'Штип'],
      ['Strumica', 'Струмица'],
      ['Kavadarci', 'Кавадарци'],
      ['Kisela Voda', 'Кисела Вода'],
      ['Sredno strucno', 'Средно стручно'],
      ['Diplomiran inzener', 'Дипломиран инженер'],
      ['Vozac', 'Возач'],
      ['Menadzer', 'Менаџер'],
      ['Medicinska sestra', 'Медицинска сестра'],
      ['ABC DOOEL Skopje', 'АБЦ ДООЕЛ Скопје'],
      ['Bozik', 'Божиќ'],
      ['Gjurgjovden', 'Ѓурѓовден'],
    ]);

    it('never applies surname rules', () => {
      expect(text('Ivanic')).toBe('Иваниц');
    });

    it('reports dictionary words and leaves Cyrillic alone', () => {
      expect(suggestAlternatives('Cair', { fieldType: 'text' })).toEqual([
        'Цаир',
      ]);
      expect(text('ул. Македонија 1')).toBe('ул. Македонија 1');
    });

    it('generic mode skips the dictionaries', () => {
      expect(transliterateMacedonian('Cair')).toBe('Цаир');
    });
  });

  describe('suggestAlternatives', () => {
    it('offers one whole-name alternative per guess', () => {
      expect(suggestAlternatives('Antic', { fieldType: 'lastName' })).toEqual([
        'Антиц',
      ]);
      expect(
        suggestAlternatives('Djordjevic', { fieldType: 'lastName' }),
      ).toEqual(['Дјордјевиќ', 'Ѓорѓевиц']);
      expect(
        suggestAlternatives('Milosevic', { fieldType: 'lastName' }),
      ).toEqual(['Милошевиц', 'Милосевиќ']);
      expect(suggestAlternatives('Hadzi', { fieldType: 'lastName' })).toEqual([
        'Хаѕи',
      ]);
      expect(suggestAlternatives('Maya', { fieldType: 'firstName' })).toEqual([
        'Маиа',
      ]);
    });

    it('is empty for unambiguous or Cyrillic input', () => {
      expect(suggestAlternatives('Bojan', { fieldType: 'firstName' })).toEqual(
        [],
      );
      expect(suggestAlternatives('Антиќ', { fieldType: 'lastName' })).toEqual(
        [],
      );
      expect(suggestAlternatives(null)).toEqual([]);
    });

    it('does not second-guess caller-supplied names', () => {
      expect(
        suggestAlternatives('Goce', {
          fieldType: 'firstName',
          knownNames: { goce: 'Гоце' },
        }),
      ).toEqual([]);
    });
  });

  describe('capitalisation', () => {
    expectEach(transliterateFirstName, [
      ['BOJAN', 'БОЈАН'],
      ['bojan', 'бојан'],
      ['LJUBICA', 'ЉУБИЦА'],
      ['NJEGOS', 'ЊЕГОШ'],
      ['DJORDJE', 'ЃОРЃЕ'],
      ['ZARKO', 'ЖАРКО'],
      ['zarko', 'жарко'],
      ['Xenia', 'Ксениа'],
    ]);
    expectEach(transliterateLastName, [
      ['ANTIC', 'АНТИЌ'],
      ['PETROVICH', 'ПЕТРОВИЌ'],
      ['MILOSEVIC', 'МИЛОШЕВИЌ'],
      ['McDonald', 'МцДоналд'],
    ]);

    it('normalises to name case when preserveCase is false', () => {
      expect(
        transliterateFullName('BOJAN', 'antic', { preserveCase: false }),
      ).toBe('Бојан Антиќ');
      expect(transliterateLastName('ПЕТРОВИЌ', { preserveCase: false })).toBe(
        'Петровиќ',
      );
    });
  });

  describe('hyphens, spaces and apostrophes', () => {
    expectEach(transliterateLastName, [
      ['Petrovic-Antic', 'Петровиќ-Антиќ'],
      ['Jovanovska-Markovic', 'Јовановска-Марковиќ'],
      ['Petrovic Antic', 'Петровиќ Антиќ'],
      ["D'Antic", "Д'Антиќ"],
      ['  Antic  ', '  Антиќ  '],
    ]);
    expectEach(transliterateFirstName, [
      ['Ana Marija', 'Ана Марија'],
      ['Ana-Marija', 'Ана-Марија'],
    ]);

    it('fullName treats only the last word as the surname', () => {
      expect(
        transliterateMacedonian('Ana Marija Antic', { fieldType: 'fullName' }),
      ).toBe('Ана Марија Антиќ');
      expect(
        transliterateMacedonian('Ivic Antic', { fieldType: 'fullName' }),
      ).toBe('Ивиц Антиќ');
    });

    it('keeps digits and other characters', () => {
      expect(transliterateMacedonian('Bojan (2) / Antic.')).toBe(
        'Бојан (2) / Антиц.',
      );
    });
  });

  describe('empty input', () => {
    it('returns an empty string for empty, null and undefined', () => {
      expect(transliterateMacedonian('')).toBe('');
      expect(transliterateMacedonian(null)).toBe('');
      expect(transliterateMacedonian(undefined)).toBe('');
      expect(transliterateLastName('   ')).toBe('   ');
      expect(transliterateFullName('', null)).toBe('');
      expect(transliterateFullName('Bojan', undefined)).toBe('Бојан');
    });
  });

  describe('already-Cyrillic input', () => {
    it('is returned unchanged', () => {
      for (const text of ['Бојан', 'Антиќ', 'Ѓорѓе Џафер', 'ЉУБИЦА']) {
        expect(transliterateLastName(text)).toBe(text);
        expect(transliterateFirstName(text)).toBe(text);
      }
    });

    it('is not converted twice', () => {
      const once = transliterateFullName('Djordje', 'Milosevic');
      expect(
        transliterateFullName(once.split(' ')[0], once.split(' ')[1]),
      ).toBe(once);
    });
  });

  describe('mixed Latin and Cyrillic input', () => {
    expectEach(transliterateLastName, [
      ['Петроvic', 'Петровиќ'],
      ['Бојан-Antic', 'Бојан-Антиќ'],
    ]);

    it('only converts the Latin parts of a full name', () => {
      expect(transliterateFullName('Бојан', 'Antic')).toBe('Бојан Антиќ');
    });

    it('detects Latin letters', () => {
      expect(containsLatin('Бојан')).toBe(false);
      expect(containsLatin('Bojan')).toBe(true);
      expect(containsLatin('Бојаn')).toBe(true);
      expect(containsLatin(null)).toBe(false);
    });
  });

  describe('name dictionary', () => {
    it('keeps keys and values the same length (case is copied by position)', () => {
      const all = {
        ...KNOWN_GIVEN_NAMES,
        ...KNOWN_COMMON_WORDS,
        ...KNOWN_SURNAME_STEMS,
        ...KNOWN_SURNAMES,
      };
      for (const [key, value] of Object.entries(all)) {
        expect(/^[a-z]+$/.test(key)).toBe(true);
        expect(Array.from(value.normalize('NFC')).length).toBe(key.length);
      }
    });
  });
});
