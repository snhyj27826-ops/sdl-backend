import {
  TransliterationFieldType,
  transliterateMacedonian,
} from '../../common/transliteration/macedonian-transliteration';

// Free-text application fields that are printed in Cyrillic, and how each is
// converted. Email, phone, EMBG and the ID card number are left as typed.
// Mirrors CYRILLIC_FIELDS in the frontend application form, except
// `municipality`: the website now sends it from a list (municipalityCode)
// and the PDF gets the official name, but older pages may still type it.
export const CYRILLIC_FIELDS = {
  firstName: 'firstName',
  fathersName: 'firstName',
  lastName: 'lastName',
  address: 'text',
  municipality: 'text',
  education: 'text',
  profession: 'text',
  employer: 'text',
  workPosition: 'text',
  employerCompanyName: 'text',
  nameDay: 'text',
} as const satisfies Record<string, TransliterationFieldType>;

export type CyrillicSourceField = keyof typeof CYRILLIC_FIELDS;
export type CyrillicTargetField = `${CyrillicSourceField}Cyrillic`;

export type ApplicantText = Partial<
  Record<CyrillicSourceField | CyrillicTargetField, string>
>;

export type CyrillicFields = Record<CyrillicTargetField, string>;

// The Cyrillic values printed on the documents. What the applicant confirmed
// (or corrected) in the form wins; when a client did not send it, the same
// rules the form uses are applied here. The typed values are never changed.
export function resolveCyrillicFields(data: ApplicantText): CyrillicFields {
  const result = {} as CyrillicFields;

  for (const [source, fieldType] of Object.entries(CYRILLIC_FIELDS) as [
    CyrillicSourceField,
    TransliterationFieldType,
  ][]) {
    const target: CyrillicTargetField = `${source}Cyrillic`;
    result[target] =
      data[target]?.trim() ||
      transliterateMacedonian(data[source], { fieldType }).trim();
  }

  return result;
}
