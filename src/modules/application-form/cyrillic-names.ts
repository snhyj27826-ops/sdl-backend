import {
  transliterateFirstName,
  transliterateLastName,
} from '../../common/transliteration/macedonian-transliteration';

export interface ApplicantNames {
  firstName?: string;
  fathersName?: string;
  lastName?: string;
  firstNameCyrillic?: string;
  fathersNameCyrillic?: string;
  lastNameCyrillic?: string;
}

export interface CyrillicNames {
  firstNameCyrillic: string;
  fathersNameCyrillic: string;
  lastNameCyrillic: string;
}

// The Cyrillic names printed on the documents. What the applicant confirmed
// (or corrected) in the form wins; when a client did not send it, the same
// rules the form uses are applied here. The typed names are never changed.
export function resolveCyrillicNames(names: ApplicantNames): CyrillicNames {
  const pick = (confirmed: string | undefined, fallback: () => string) =>
    confirmed?.trim() || fallback().trim();

  return {
    firstNameCyrillic: pick(names.firstNameCyrillic, () =>
      transliterateFirstName(names.firstName),
    ),
    fathersNameCyrillic: pick(names.fathersNameCyrillic, () =>
      transliterateFirstName(names.fathersName),
    ),
    lastNameCyrillic: pick(names.lastNameCyrillic, () =>
      transliterateLastName(names.lastName),
    ),
  };
}
