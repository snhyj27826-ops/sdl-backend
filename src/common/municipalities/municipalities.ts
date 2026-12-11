// The 80 municipalities of North Macedonia. The code is what is stored on
// members, volunteers, applications and staff accounts; names are for display
// only. Codes never change once used.
//
// `skopje` marks the ten municipalities of the City of Skopje, so sdl-admin
// can assign the whole city at once.

export interface Municipality {
  code: string;
  mk: string;
  sr: string;
  en: string;
  skopje?: true;
}

type Row = [code: string, mk: string, en: string, aliases?: string[]];

// Aliases are short forms people type. They are compared after
// normalisation (see normalizePlace).
const SKOPJE: Row[] = [
  ['aerodrom', 'Аеродром', 'Aerodrom'],
  ['butel', 'Бутел', 'Butel'],
  ['gazi-baba', 'Гази Баба', 'Gazi Baba'],
  ['gjorce-petrov', 'Ѓорче Петров', 'Gjorče Petrov'],
  ['karpos', 'Карпош', 'Karpoš'],
  ['kisela-voda', 'Кисела Вода', 'Kisela Voda'],
  ['saraj', 'Сарај', 'Saraj'],
  ['centar', 'Центар', 'Centar'],
  ['cair', 'Чаир', 'Čair'],
  ['suto-orizari', 'Шуто Оризари', 'Šuto Orizari'],
];

const OTHERS: Row[] = [
  ['aracinovo', 'Арачиново', 'Aračinovo'],
  ['berovo', 'Берово', 'Berovo'],
  ['bitola', 'Битола', 'Bitola'],
  ['bogdanci', 'Богданци', 'Bogdanci'],
  ['bogovinje', 'Боговиње', 'Bogovinje'],
  ['bosilovo', 'Босилово', 'Bosilovo'],
  ['brvenica', 'Брвеница', 'Brvenica'],
  ['valandovo', 'Валандово', 'Valandovo'],
  ['vasilevo', 'Василево', 'Vasilevo'],
  ['vevcani', 'Вевчани', 'Vevčani'],
  ['veles', 'Велес', 'Veles'],
  ['vinica', 'Виница', 'Vinica'],
  ['vrapciste', 'Врапчиште', 'Vrapčište'],
  ['gevgelija', 'Гевгелија', 'Gevgelija'],
  ['gostivar', 'Гостивар', 'Gostivar'],
  ['gradsko', 'Градско', 'Gradsko'],
  ['debar', 'Дебар', 'Debar'],
  ['debarca', 'Дебарца', 'Debarca'],
  ['delcevo', 'Делчево', 'Delčevo'],
  ['demir-kapija', 'Демир Капија', 'Demir Kapija'],
  ['demir-hisar', 'Демир Хисар', 'Demir Hisar'],
  ['dojran', 'Дојран', 'Dojran'],
  ['dolneni', 'Долнени', 'Dolneni'],
  ['zelino', 'Желино', 'Želino'],
  ['zelenikovo', 'Зелениково', 'Zelenikovo'],
  ['zrnovci', 'Зрновци', 'Zrnovci'],
  ['ilinden', 'Илинден', 'Ilinden'],
  ['jegunovce', 'Јегуновце', 'Jegunovce'],
  ['kavadarci', 'Кавадарци', 'Kavadarci'],
  ['karbinci', 'Карбинци', 'Karbinci'],
  ['kicevo', 'Кичево', 'Kičevo'],
  ['konce', 'Конче', 'Konče'],
  ['kocani', 'Кочани', 'Kočani'],
  ['kratovo', 'Кратово', 'Kratovo'],
  ['kriva-palanka', 'Крива Паланка', 'Kriva Palanka'],
  ['krivogastani', 'Кривогаштани', 'Krivogaštani'],
  ['krusevo', 'Крушево', 'Kruševo'],
  ['kumanovo', 'Куманово', 'Kumanovo'],
  ['lipkovo', 'Липково', 'Lipkovo'],
  ['lozovo', 'Лозово', 'Lozovo'],
  [
    'mavrovo-rostuse',
    'Маврово и Ростуше',
    'Mavrovo and Rostuše',
    ['mavrovo', 'mavrovo rostuse'],
  ],
  ['makedonska-kamenica', 'Македонска Каменица', 'Makedonska Kamenica'],
  ['makedonski-brod', 'Македонски Брод', 'Makedonski Brod'],
  ['mogila', 'Могила', 'Mogila'],
  ['negotino', 'Неготино', 'Negotino'],
  ['novaci', 'Новаци', 'Novaci'],
  ['novo-selo', 'Ново Село', 'Novo Selo'],
  ['ohrid', 'Охрид', 'Ohrid'],
  ['pehcevo', 'Пехчево', 'Pehčevo'],
  ['petrovec', 'Петровец', 'Petrovec'],
  ['plasnica', 'Пласница', 'Plasnica'],
  ['prilep', 'Прилеп', 'Prilep'],
  ['probistip', 'Пробиштип', 'Probištip'],
  ['radovis', 'Радовиш', 'Radoviš'],
  ['rankovce', 'Ранковце', 'Rankovce'],
  ['resen', 'Ресен', 'Resen'],
  ['rosoman', 'Росоман', 'Rosoman'],
  ['sveti-nikole', 'Свети Николе', 'Sveti Nikole'],
  ['sopiste', 'Сопиште', 'Sopište'],
  ['staro-nagoricane', 'Старо Нагоричане', 'Staro Nagoričane'],
  ['struga', 'Струга', 'Struga'],
  ['strumica', 'Струмица', 'Strumica'],
  ['studenicani', 'Студеничани', 'Studeničani'],
  ['tearce', 'Теарце', 'Tearce'],
  ['tetovo', 'Тетово', 'Tetovo'],
  ['centar-zupa', 'Центар Жупа', 'Centar Župa'],
  ['caska', 'Чашка', 'Čaška'],
  ['cesinovo-oblesevo', 'Чешиново-Облешево', 'Češinovo-Obleševo'],
  ['cucer-sandevo', 'Чучер-Сандево', 'Čučer-Sandevo'],
  ['stip', 'Штип', 'Štip'],
];

// Serbian Cyrillic differs only in a few letters; Gevgelija has its own name.
const SERBIAN: Record<string, string> = { gevgelija: 'Ђевђелија' };
const toSerbian = (mk: string) =>
  mk
    .replace(/Ѓ/g, 'Ђ')
    .replace(/ѓ/g, 'ђ')
    .replace(/Ќ/g, 'Ћ')
    .replace(/ќ/g, 'ћ')
    .replace(/Ѕ/g, 'Дз')
    .replace(/ѕ/g, 'дз');

const toMunicipality = (
  [code, mk, en]: Row,
  skopje: boolean,
): Municipality => ({
  code,
  mk,
  sr: SERBIAN[code] ?? toSerbian(mk),
  en,
  ...(skopje ? { skopje: true as const } : {}),
});

// Sorted by Macedonian name.
export const MUNICIPALITIES: readonly Municipality[] = [
  ...SKOPJE.map((row) => toMunicipality(row, true)),
  ...OTHERS.map((row) => toMunicipality(row, false)),
].sort((a, b) => a.mk.localeCompare(b.mk, 'mk'));

export const MUNICIPALITY_CODES: readonly string[] = MUNICIPALITIES.map(
  (m) => m.code,
);

const BY_CODE = new Map(MUNICIPALITIES.map((m) => [m.code, m]));

export function findMunicipality(code: string | null | undefined) {
  return code ? BY_CODE.get(code) : undefined;
}

export function isMunicipalityCode(value: unknown): value is string {
  return typeof value === 'string' && BY_CODE.has(value);
}

// ---- Matching typed text ----

const CYRILLIC_TO_ASCII: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'g',
  ђ: 'g',
  е: 'e',
  ж: 'z',
  з: 'z',
  ѕ: 'z',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'l',
  м: 'm',
  н: 'n',
  њ: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'k',
  ћ: 'k',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'c',
  џ: 'z',
  ш: 's',
};

// Words around a municipality name that say nothing about which one it is.
const FILLER = new Set([
  'opstina',
  'opshtina',
  'opstini',
  'op',
  'municipality',
  'of',
  'grad',
  'i',
  'and',
  'r',
  'rs',
  'rm',
  'rsm',
  'makedonija',
  'macedonia',
  'north',
  'severna',
  'republika',
]);

// Lower-case ASCII with Cyrillic and Latin spellings brought together: "Ѓорче Петров", "Gjorče Petrov" and "Gjorce petrov" all become
// "gorce petrov".
export function normalizePlace(text: string): string {
  const ascii = [...text.toLowerCase()]
    .map((ch) => CYRILLIC_TO_ASCII[ch] ?? ch)
    .join('')
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return ascii
    .replace(/gj|dj/g, 'g')
    .replace(/kj/g, 'k')
    .replace(/ch/g, 'c')
    .replace(/sh/g, 's')
    .replace(/zh|dz/g, 'z')
    .replace(/lj/g, 'l')
    .replace(/nj/g, 'n')
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((word) => word && !FILLER.has(word))
    .join(' ');
}

const ROWS = [...SKOPJE, ...OTHERS];
// Every known spelling, normalised, longest first so "centar zupa" is tried
// before "centar".
const SPELLINGS: { text: string; code: string }[] = ROWS.flatMap(
  ([code, mk, en, aliases = []]) =>
    [mk, en, ...aliases].map((name) => ({ text: normalizePlace(name), code })),
).sort((a, b) => b.text.length - a.text.length);

// The municipality a typed value means, or undefined when it is unknown or
// names more than one (e.g. just "Скопје"). An exact match wins; otherwise a
// name found as whole words inside the text ("Кисела Вода, Скопје") counts
// when only one municipality is found that way.
export function matchMunicipality(
  text: string | null | undefined,
): Municipality | undefined {
  const value = normalizePlace(text ?? '');
  if (!value) return undefined;
  const exact = SPELLINGS.find((s) => s.text === value);
  if (exact) return findMunicipality(exact.code);

  let rest = ` ${value} `;
  const found = new Set<string>();
  for (const spelling of SPELLINGS) {
    const needle = ` ${spelling.text} `;
    if (rest.includes(needle)) {
      found.add(spelling.code);
      // So "centar" is not found again inside "centar zupa".
      rest = rest.replace(needle, ' ');
    }
  }
  return found.size === 1 ? findMunicipality([...found][0]) : undefined;
}
