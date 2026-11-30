/*
 * Diacritic restoration for personal names typed on an English keyboard.
 *
 * KEEP IN SYNC: this file is duplicated verbatim in
 *   sdl-frontend/src/app/shared/utils/transliteration/
 *   sdl-backend/src/common/transliteration/
 *
 * Letter-by-letter rules cannot know that "Zarko" is Žarko (Жарко) while
 * "Zoran" is Зоран: on a QWERTY keyboard š, ž and č collapse into s, z and c.
 * These lists recover the diacritics for common names where the ASCII
 * spelling is used overwhelmingly for the diacritic form. They are
 * deliberately short: a wrong guess here is worse than no guess, and every
 * hit is reported as an ambiguity so the user is asked to verify it.
 *
 * Keys are lowercase ASCII as typed; values are the Latin spelling with
 * diacritics and must have the same length as the key, so the typed
 * capitalisation can be copied letter by letter (enforced by the unit tests).
 */

/** Whole-word matches for given names (also used for father's names). */
export const KNOWN_GIVEN_NAMES: Readonly<Record<string, string>> = {
  blaze: 'blaže',
  blazo: 'blažo',
  bozana: 'božana',
  bozidar: 'božidar',
  bozin: 'božin',
  bozo: 'božo',
  caslav: 'časlav',
  cedo: 'čedo',
  cedomir: 'čedomir',
  dragisa: 'dragiša',
  dusan: 'dušan',
  dusanka: 'dušanka',
  dusica: 'dušica',
  dusko: 'duško',
  ljupce: 'ljupče',
  ljupco: 'ljupčo',
  milos: 'miloš',
  misa: 'miša',
  natasa: 'nataša',
  nebojsa: 'nebojša',
  njegos: 'njegoš',
  pance: 'panče',
  pejcin: 'pejčin',
  radisa: 'radiša',
  ruzica: 'ružica',
  saban: 'šaban',
  sasa: 'saša',
  sasko: 'saško',
  sefket: 'šefket',
  sinisa: 'siniša',
  snezana: 'snežana',
  stanisa: 'staniša',
  stojce: 'stojče',
  trajce: 'trajče',
  vance: 'vanče',
  visnja: 'višnja',
  zaklina: 'žaklina',
  zarko: 'žarko',
  zeljka: 'željka',
  zeljko: 'željko',
  zivka: 'živka',
  zivko: 'živko',
  zivojin: 'živojin',
  zivorad: 'živorad',
};

/**
 * Surname stems, matched only when followed by one of SURNAME_SUFFIXES
 * (e.g. "milos" + "evic" -> Milošević, "trajc" + "evski" -> Trajčevski).
 * Listed explicitly instead of derived from the given names, because short
 * derived stems produce false hits (Kocić is Коциќ, not Кочиќ).
 */
export const KNOWN_SURNAME_STEMS: Readonly<Record<string, string>> = {
  blaz: 'blaž',
  boz: 'bož',
  bozin: 'božin',
  kovac: 'kovač',
  ljupc: 'ljupč',
  milos: 'miloš',
  panc: 'panč',
  pejcin: 'pejčin',
  stojc: 'stojč',
  trajc: 'trajč',
  vanc: 'vanč',
  zark: 'žark',
  zivk: 'živk',
};

/** Surnames that are a stem on their own ("Kovac" -> Ковач). */
export const KNOWN_SURNAMES: Readonly<Record<string, string>> = {
  kovac: 'kovač',
};

/**
 * Patronymic / family-name suffixes that may follow a KNOWN_SURNAME_STEMS
 * entry. Matched longest first.
 */
export const SURNAME_SUFFIXES: readonly string[] = [
  'ovska',
  'evska',
  'ovski',
  'evski',
  'oska',
  'eska',
  'oski',
  'eski',
  'ovic',
  'evic',
  'ska',
  'ski',
  'ova',
  'eva',
  'ic',
  'ov',
  'ev',
];
