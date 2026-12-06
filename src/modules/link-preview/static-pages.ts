// Titles and descriptions of the website's fixed pages, in Macedonian (the
// site's default language). They follow PAGE_TITLE_* and the page subtitles
// in sdl-frontend/src/assets/i18n/mk.json; keep the two in step.

export const SITE_NAME = 'Српска демократска лига';

export const DEFAULT_TITLE = 'Српска демократска лига | СДЛ';

export const DEFAULT_DESCRIPTION =
  'Официјална веб-страница на Српската демократска лига (СДЛ): вести, програми, документи и зачленување.';

export interface StaticPage {
  title: string;
  description?: string;
}

// Keyed by path without leading or trailing slash.
export const STATIC_PAGES: Record<string, StaticPage> = {
  '': { title: DEFAULT_TITLE },
  apply: {
    title: 'Пријава за членство | СДЛ',
    description:
      'Дали сакате да станете член? Пополнете го формуларот за апликација и придружете се на Српската демократска лига.',
  },
  about: {
    title: 'За партијата | СДЛ',
    description:
      'Дознајте повеќе за нашата организација, нашата мисија и вредностите што ги водат нашите дела.',
  },
  'about/sdl': { title: 'За СДЛ | СДЛ' },
  'about/mission-vision': { title: 'Мисија и визија | СДЛ' },
  agenda: { title: 'Агенда | СДЛ' },
  news: {
    title: 'Прес центар | СДЛ',
    description:
      'Бидете информирани со најновите ажурирања, соопштенија за јавноста и настани од Српската демократска лига.',
  },
  videos: {
    title: 'Видеа | СДЛ',
    description: 'Погледнете ги најновите видеа од СДЛ.',
  },
  history: {
    title: 'Историја | СДЛ',
    description:
      'Истражете ја нашата историја, клучните моменти и патот што ја обликуваше нашата организација.',
  },
  contact: {
    title: 'Контакт | СДЛ',
    description: 'Тука сме да одговориме на вашите прашања.',
  },
  'public-information/documents': {
    title: 'Документи | СДЛ',
    description:
      'Официјалните документи, правилници, финансиски извештаи, статути и законски обрасци на Српската демократска лига.',
  },
  'public-information/programs': {
    title: 'Програми | СДЛ',
    description:
      'Прегледајте и преземете ги официјалните програми и планови на Српската демократска лига.',
  },
  'public-information/party-bodies/central-committee': {
    title: 'Централен одбор | СДЛ',
    description:
      'Запознајте го Централниот одбор на Српската демократска лига.',
  },
  'public-information/party-bodies/executive-committee': {
    title: 'Извршен одбор | СДЛ',
    description: 'Запознајте го Извршниот одбор на Српската демократска лига.',
  },
};

// Pages that show one person, by the category the website asks for.
export const PERSON_PAGES: Record<string, { category: string; role: string }> =
  {
    'organization/president': { category: 'president', role: 'Претседател' },
    'organization/vice-president': {
      category: 'vice-president',
      role: 'Потпретседател',
    },
    'organization/secretary-general': {
      category: 'secretary-general',
      role: 'Генерален секретар',
    },
    'public-information/contact-person': {
      category: 'contact-person',
      role: 'Лице за контакт',
    },
  };
