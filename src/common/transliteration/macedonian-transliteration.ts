/*
 * Latin -> Macedonian Cyrillic transliteration for personal names and the
 * other free-text fields of a form (addresses, municipalities, occupations).
 *
 * KEEP IN SYNC: this file is duplicated verbatim in
 *   sdl-frontend/src/app/shared/utils/transliteration/
 *   sdl-backend/src/common/transliteration/
 * so the form preview and the generated PDFs always agree. It has no imports
 * besides the name dictionary, so a `diff -r` of the two folders is the check.
 *
 * Pipeline, per run of letters (hyphens, apostrophes and spaces split runs
 * and are kept as they are):
 *
 *  1. Runs without Latin letters (already Cyrillic, digits...) are returned
 *     unchanged, so the conversion is idempotent.
 *  2. Dictionaries (all field types except 'generic'): restore diacritics
 *     lost on an English keyboard, e.g. "Zarko" -> "Žarko", "Milosevic" ->
 *     "Miloševic", and for 'text' fields "Cair" -> "Čair", "vozac" -> "vozač".
 *  3. Surname endings (last names only): Serbian-origin surnames end in -ić,
 *     which ASCII users type as -ic or -ich. "-ic"/"-ich" at the end of a
 *     surname becomes -иќ; "-icevic" becomes -ичевиќ (Jović -> Jovičević).
 *     A "c" anywhere else stays ц, so Cvetan and Car are untouched.
 *  4. Letter mapping, longest match first, so "lj", "nj", "dž", "dzh" win over
 *     their single letters. "dz" is contextual (see resolveDz).
 *
 * Every guess that could reasonably be wrong is reported as an ambiguity
 * (see transliterateMacedonianDetailed) so the UI can ask the user to verify.
 */

import {
  KNOWN_COMMON_WORDS,
  KNOWN_GIVEN_NAMES,
  KNOWN_SURNAME_STEMS,
  KNOWN_SURNAMES,
  SURNAME_SUFFIXES,
} from './macedonian-name-dictionary';

export type TransliterationFieldType =
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'text'
  | 'generic';

export interface TransliterationOptions {
  /**
   * What the text represents:
   *  - 'firstName': given-name dictionary.
   *  - 'lastName': surname dictionary and the -ic/-ich surname rules.
   *  - 'fullName': the last word is a lastName, the others firstNames.
   *  - 'text': free text in a form (address, municipality, occupation...):
   *    common-word and given-name dictionaries, no surname rules.
   *  - 'generic' (default): letter mapping only.
   */
  fieldType?: TransliterationFieldType;
  /**
   * true (default): keep the capitalisation as typed.
   * false: normalise every name part to "Title" case (БОЈАН / бојан -> Бојан).
   */
  preserveCase?: boolean;
  /**
   * Overrides for Latin sequences, keyed by lowercase Latin
   * (e.g. { dj: 'дј', dz: 'ѕ', c: 'ц', y: 'и' }). An override always wins
   * over the contextual default and is no longer reported as ambiguous.
   * New sequences may be added the same way (e.g. { tj: 'ќ' }).
   */
  ambiguousMappings?: Record<string, string>;
  /**
   * Extra whole-word corrections (names or other words), keyed by lowercase
   * ASCII as typed. Applied to every field type except 'generic'. The value
   * may be Latin with diacritics or Cyrillic ({ goce: 'Гоце' }).
   */
  knownNames?: Record<string, string>;
  /** Use the built-in name and common-word dictionaries (default true). */
  useNameDictionary?: boolean;
  /** Apply the -ic/-ich surname rules to last names (default true). */
  applySurnameRules?: boolean;
}

export type AmbiguityCode =
  | 'dj'
  | 'dz'
  | 'surnameEnding'
  | 'knownName'
  | 'foreignLetter';

export interface TransliterationAmbiguity {
  code: AmbiguityCode;
  /** The Latin text as typed (a letter sequence or a whole word). */
  source: string;
  /** What was chosen for `source`. */
  chosen: string;
  /** Other plausible conversions of `source`. */
  alternatives: string[];
}

export interface TransliterationResult {
  input: string;
  result: string;
  ambiguities: TransliterationAmbiguity[];
}

type WordMode = 'firstName' | 'lastName' | 'text' | 'generic';

/*
 * Standard Macedonian / Serbo-Croatian Latin, Macedonian romanisation
 * (ǵ ḱ ẑ) and the ASCII digraphs people type without a Balkan keyboard.
 * Unicode digraph ligatures (ǆ ǉ ǌ) are included for completeness.
 */
const BASE_MAPPINGS: Readonly<Record<string, string>> = {
  a: 'а',
  b: 'б',
  c: 'ц',
  d: 'д',
  e: 'е',
  f: 'ф',
  g: 'г',
  h: 'х',
  i: 'и',
  j: 'ј',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  z: 'з',
  // Letters Macedonian does not have: closest conventional rendering.
  q: 'ку',
  w: 'в',
  x: 'кс',
  y: 'ј',
  // Diacritics (Serbian/Croatian Latin and Macedonian romanisation).
  č: 'ч',
  ć: 'ќ',
  đ: 'ѓ',
  š: 'ш',
  ž: 'ж',
  ǵ: 'ѓ',
  ḱ: 'ќ',
  ẑ: 'ѕ',
  ǆ: 'џ',
  ǉ: 'љ',
  ǌ: 'њ',
  // Digraphs.
  dž: 'џ',
  lj: 'љ',
  nj: 'њ',
  dj: 'ѓ',
  gj: 'ѓ',
  kj: 'ќ',
  ch: 'ч',
  sh: 'ш',
  zh: 'ж',
  dz: 'џ', // contextual, see resolveDz
  dzh: 'џ',
};

// Alternatives reported for letters Macedonian does not have.
const FOREIGN_LETTERS: ReadonlyMap<string, string[]> = new Map([
  ['q', ['к']],
  ['w', ['у']],
  ['x', ['кс']],
  ['y', ['и']],
]);

const SURNAME_STEMS: ReadonlyMap<string, string> = new Map(
  Object.entries(KNOWN_SURNAME_STEMS),
);

const LATIN = /\p{Script=Latin}/u;
const LETTER_RUN = /[\p{L}\p{M}]+/gu;
const DIACRITIC_INPUT = /[čćšžđǵḱẑǆ]/iu;
const CONSONANTS = new Set(Array.from('bcčćdđfgǵhjkḱlmnpqrsštvwxzžẑ'));

interface Context {
  mappings: Map<string, string>;
  overrides: Set<string>;
  maxKeyLength: number;
  /** The input already uses diacritics, so the user could have typed dž. */
  hasDiacritics: boolean;
  /** Caller-supplied names: a decision, so never reported as ambiguous. */
  customNames: Map<string, string>;
  givenNames: Map<string, string>;
  surnames: Map<string, string>;
  commonWords: Map<string, string>;
  useNameDictionary: boolean;
  applySurnameRules: boolean;
  ambiguities: TransliterationAmbiguity[];
}

/**
 * Converts Latin text to Macedonian Cyrillic.
 * Null/undefined become ''. Text without Latin letters is returned unchanged.
 */
export function transliterateMacedonian(
  input: string | null | undefined,
  options: TransliterationOptions = {},
): string {
  return transliterateMacedonianDetailed(input, options).result;
}

/** Same as transliterateMacedonian, plus the guesses the user should verify. */
export function transliterateMacedonianDetailed(
  input: string | null | undefined,
  options: TransliterationOptions = {},
): TransliterationResult {
  const original = input ?? '';
  if (!containsLatin(original)) {
    return {
      input: original,
      result: options.preserveCase === false ? toNameCase(original) : original,
      ambiguities: [],
    };
  }

  const text = original.normalize('NFC');
  const context = createContext(text, options);
  const fieldType = options.fieldType ?? 'generic';

  let result: string;
  if (fieldType === 'fullName') {
    // Last whitespace-separated word is the surname ("Ana Marija Petrovic").
    const parts = text.split(/(\s+)/);
    let surnameIndex = -1;
    for (let i = parts.length - 1; i >= 0; i--) {
      if (/\p{L}/u.test(parts[i])) {
        surnameIndex = i;
        break;
      }
    }
    result = parts
      .map((part, index) =>
        convertText(
          part,
          index === surnameIndex ? 'lastName' : 'firstName',
          context,
        ),
      )
      .join('');
  } else {
    result = convertText(text, fieldType, context);
  }

  return {
    input: original,
    result: options.preserveCase === false ? toNameCase(result) : result,
    ambiguities: dedupe(context.ambiguities),
  };
}

export function transliterateFirstName(
  input: string | null | undefined,
  options: Omit<TransliterationOptions, 'fieldType'> = {},
): string {
  return transliterateMacedonian(input, { ...options, fieldType: 'firstName' });
}

export function transliterateLastName(
  input: string | null | undefined,
  options: Omit<TransliterationOptions, 'fieldType'> = {},
): string {
  return transliterateMacedonian(input, { ...options, fieldType: 'lastName' });
}

export function transliterateFullName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  options: Omit<TransliterationOptions, 'fieldType'> = {},
): string {
  return [
    transliterateFirstName(firstName, options).trim(),
    transliterateLastName(lastName, options).trim(),
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Whole-text alternatives to the default result, one per reported guess
 * (each produced by flipping that single guess), in the order the guesses
 * were made:
 * suggestAlternatives('Antic', { fieldType: 'lastName' }) -> ['Антиц'].
 * Empty when nothing was ambiguous.
 */
export function suggestAlternatives(
  input: string | null | undefined,
  options: TransliterationOptions = {},
): string[] {
  const { result, ambiguities } = transliterateMacedonianDetailed(
    input,
    options,
  );
  const variants: TransliterationOptions[] = [];

  for (const ambiguity of ambiguities) {
    if (ambiguity.code === 'knownName') {
      variants.push({ useNameDictionary: false });
    } else if (ambiguity.code === 'surnameEnding') {
      variants.push({ applySurnameRules: false });
    } else {
      for (const alternative of ambiguity.alternatives) {
        variants.push({
          ambiguousMappings: { [ambiguity.source.toLowerCase()]: alternative },
        });
      }
    }
  }

  const suggestions: string[] = [];
  for (const variant of variants) {
    const suggestion = transliterateMacedonian(input, {
      ...options,
      ...variant,
      ambiguousMappings: {
        ...options.ambiguousMappings,
        ...variant.ambiguousMappings,
      },
    });
    if (suggestion !== result && !suggestions.includes(suggestion)) {
      suggestions.push(suggestion);
    }
  }
  return suggestions;
}

/** True when the text contains at least one Latin letter. */
export function containsLatin(text: string | null | undefined): boolean {
  return !!text && LATIN.test(text);
}

function createContext(text: string, options: TransliterationOptions): Context {
  const mappings = new Map(Object.entries(BASE_MAPPINGS));
  const overrides = new Set<string>();
  for (const [key, value] of Object.entries(options.ambiguousMappings ?? {})) {
    const normalized = key.normalize('NFC').toLowerCase();
    if (normalized && Array.from(normalized).every((c) => LATIN.test(c))) {
      mappings.set(normalized, value);
      overrides.add(normalized);
    }
  }

  const custom = new Map<string, string>();
  for (const [key, value] of Object.entries(options.knownNames ?? {})) {
    custom.set(key.normalize('NFC').toLowerCase(), value.normalize('NFC'));
  }

  const useNameDictionary = options.useNameDictionary !== false;
  const builtInGiven = useNameDictionary ? KNOWN_GIVEN_NAMES : {};
  const builtInSurnames = useNameDictionary ? KNOWN_SURNAMES : {};
  const builtInWords = useNameDictionary ? KNOWN_COMMON_WORDS : {};

  return {
    mappings,
    overrides,
    maxKeyLength: Math.max(
      ...Array.from(mappings.keys(), (key) => Array.from(key).length),
    ),
    hasDiacritics: DIACRITIC_INPUT.test(text),
    customNames: custom,
    givenNames: new Map(Object.entries(builtInGiven)),
    // Free text often names people (streets, saints, companies).
    commonWords: new Map([
      ...Object.entries(builtInGiven),
      ...Object.entries(builtInWords),
    ]),
    surnames: new Map([
      ...Object.entries(builtInGiven),
      ...Object.entries(builtInSurnames),
    ]),
    useNameDictionary,
    applySurnameRules: options.applySurnameRules !== false,
    ambiguities: [],
  };
}

function convertText(text: string, mode: WordMode, context: Context): string {
  return text.replace(LETTER_RUN, (run) => convertRun(run, mode, context));
}

function convertRun(run: string, mode: WordMode, context: Context): string {
  if (!containsLatin(run)) {
    return run;
  }

  const surnameRules = mode === 'lastName' && context.applySurnameRules;
  const restored =
    mode === 'generic' ? null : restoreKnownName(run, mode, context);
  const beforeEndings = restored?.latin ?? run;
  const latin = surnameRules
    ? applySurnameEndings(beforeEndings)
    : beforeEndings;
  const result = mapLetters(latin, context, true);

  if (latin !== beforeEndings) {
    const alternative = mapLetters(beforeEndings, context, false);
    if (alternative !== result) {
      context.ambiguities.push({
        code: 'surnameEnding',
        source: run,
        chosen: result,
        alternatives: [alternative],
      });
    }
  }

  if (restored?.guessed) {
    const plain = surnameRules ? applySurnameEndings(run) : run;
    const alternative = mapLetters(plain, context, false);
    if (alternative !== result) {
      context.ambiguities.push({
        code: 'knownName',
        source: run,
        chosen: result,
        alternatives: [alternative],
      });
    }
  }

  return result;
}

/**
 * Diacritic restoration from the name dictionaries, or null when unknown.
 * `guessed` is false for caller-supplied names.
 */
function restoreKnownName(
  run: string,
  mode: WordMode,
  context: Context,
): { latin: string; guessed: boolean } | null {
  const lower = run.toLowerCase();
  const custom = context.customNames.get(lower);
  if (custom !== undefined) {
    return { latin: matchCase(run, custom), guessed: false };
  }

  const words =
    mode === 'lastName'
      ? context.surnames
      : mode === 'text'
        ? context.commonWords
        : context.givenNames;
  const whole = words.get(lower);
  if (whole !== undefined) {
    return { latin: matchCase(run, whole), guessed: true };
  }

  if (mode !== 'lastName' || !context.useNameDictionary) {
    return null;
  }

  for (const suffix of SURNAME_SUFFIXES) {
    if (!lower.endsWith(suffix)) {
      continue;
    }
    const stem = SURNAME_STEMS.get(lower.slice(0, -suffix.length));
    if (stem !== undefined) {
      return { latin: matchCase(run, stem + suffix), guessed: true };
    }
  }

  return null;
}

/**
 * -ic / -ich at the end of a surname -> -ić (Antic -> Antić, Petrovich ->
 * Petrović); -icevic -> -ičević, because ć softens to č before -ević
 * (Jovicevic -> Jovičević). At least two letters must precede the ending.
 */
function applySurnameEndings(word: string): string {
  const icevic = /^(.{2,})(icevic)$/iu.exec(word);
  if (icevic) {
    return icevic[1] + matchCase(icevic[2], 'ičević');
  }

  const ic = /^(.{2,}?)(ich|ic)$/iu.exec(word);
  if (ic) {
    return ic[1] + matchCase(ic[2], 'ić');
  }

  return word;
}

/** Longest-match letter mapping with contextual rules. */
function mapLetters(text: string, context: Context, record: boolean): string {
  const chars = Array.from(text);
  const lowers = chars.map((c) => Array.from(c.toLowerCase())[0] ?? c);
  const wordIsUpper = isAllUpper(chars);
  let output = '';

  for (let i = 0; i < chars.length; ) {
    if (!LATIN.test(chars[i])) {
      output += chars[i];
      i += 1;
      continue;
    }

    let consumed = 0;
    for (let length = context.maxKeyLength; length >= 1; length--) {
      if (i + length > chars.length) {
        continue;
      }
      const source = chars.slice(i, i + length);
      const key = lowers.slice(i, i + length).join('');
      const mapped = resolve(key, lowers[i + length], context);
      if (mapped === undefined) {
        continue;
      }

      output += applyCase(source, mapped, wordIsUpper);
      if (record) {
        recordAmbiguity(key, source.join(''), mapped, context);
      }
      consumed = length;
      break;
    }

    if (consumed === 0) {
      // Other accented Latin letters (é, ü, ő...): map the base letter.
      const base = lowers[i].normalize('NFD').replace(/\p{M}/gu, '');
      const mapped = context.mappings.get(base);
      output +=
        mapped === undefined
          ? chars[i]
          : applyCase([chars[i]], mapped, wordIsUpper);
      consumed = 1;
    }

    i += consumed;
  }

  return output;
}

function resolve(
  key: string,
  next: string | undefined,
  context: Context,
): string | undefined {
  if (key === 'dz' && !context.overrides.has(key)) {
    return resolveDz(next, context);
  }
  return context.mappings.get(key);
}

/*
 * "dz" is either Macedonian ѕ (official romanisation "dz") or џ typed
 * without the caron (Hadzi -> Хаџи, Dzafer -> Џафер). In names џ is far more
 * common, so it is the default, except:
 *  - before a consonant, where only ѕ is plausible (Dzvezdan -> Ѕвездан);
 *  - when the input already contains diacritics: that user could have typed
 *    "dž", so a plain "dz" is meant literally as ѕ.
 */
function resolveDz(next: string | undefined, context: Context): string {
  if (context.hasDiacritics || (next !== undefined && CONSONANTS.has(next))) {
    return 'ѕ';
  }
  return 'џ';
}

function recordAmbiguity(
  key: string,
  source: string,
  chosen: string,
  context: Context,
): void {
  if (context.overrides.has(key)) {
    return;
  }
  if (key === 'dj') {
    context.ambiguities.push({
      code: 'dj',
      source,
      chosen,
      alternatives: ['дј'],
    });
  } else if (key === 'dz') {
    context.ambiguities.push({
      code: 'dz',
      source,
      chosen,
      alternatives: [chosen === 'ѕ' ? 'џ' : 'ѕ'],
    });
  } else if (FOREIGN_LETTERS.has(key)) {
    context.ambiguities.push({
      code: 'foreignLetter',
      source,
      chosen,
      alternatives: FOREIGN_LETTERS.get(key) ?? [],
    });
  }
}

function isUpper(char: string): boolean {
  return char !== char.toLowerCase();
}

function isLetter(char: string): boolean {
  return char.toLowerCase() !== char.toUpperCase();
}

function isAllUpper(chars: string[]): boolean {
  const letters = chars.filter(isLetter);
  return letters.length > 1 && letters.every(isUpper);
}

/**
 * Case of one mapped chunk: "LJ" in an all-caps word -> "Љ"; "Lj" -> "Љ";
 * "X" in "Xenia" -> "Кс" but in "MAX" -> "КС".
 */
function applyCase(
  source: string[],
  mapped: string,
  wordIsUpper: boolean,
): string {
  if (!isUpper(source[0])) {
    return mapped;
  }
  if (wordIsUpper || (source.length > 1 && source.every(isUpper))) {
    return mapped.toUpperCase();
  }
  return mapped.charAt(0).toUpperCase() + mapped.slice(1);
}

/** Copies the capitalisation of `source` onto `target`. */
function matchCase(source: string, target: string): string {
  const sourceChars = Array.from(source);
  const targetChars = Array.from(target);

  if (sourceChars.length === targetChars.length) {
    return targetChars
      .map((char, i) =>
        isUpper(sourceChars[i]) ? char.toUpperCase() : char.toLowerCase(),
      )
      .join('');
  }

  const letters = sourceChars.filter(isLetter);
  if (letters.length > 0 && letters.every(isUpper)) {
    return target.toUpperCase();
  }
  if (sourceChars[0] !== undefined && isUpper(sourceChars[0])) {
    return target.charAt(0).toUpperCase() + target.slice(1).toLowerCase();
  }
  return target.toLowerCase();
}

function toNameCase(text: string): string {
  return text.replace(
    LETTER_RUN,
    (run) => run.charAt(0).toUpperCase() + run.slice(1).toLowerCase(),
  );
}

function dedupe(
  ambiguities: TransliterationAmbiguity[],
): TransliterationAmbiguity[] {
  const seen = new Set<string>();
  return ambiguities.filter((ambiguity) => {
    const key = `${ambiguity.code}:${ambiguity.source.toLowerCase()}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
