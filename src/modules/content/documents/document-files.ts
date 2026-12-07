import { BadRequestException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { resolve, sep } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';

// Public documents are served by the backend's /uploads route.
export const DOCUMENTS_DIR = resolve(UPLOADS_DIR, 'documents');
export const DOCUMENTS_URL_PREFIX = '/uploads/documents/';
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export interface UploadedDocumentFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

// Macedonian and Serbian Cyrillic, as in the existing file names
// (Изборен законик → izboren-zakonik).
const LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'gj',
  ђ: 'dj',
  е: 'e',
  ж: 'zh',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'kj',
  ћ: 'c',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  џ: 'dzh',
  ш: 'sh',
};

export function slugify(text: string): string {
  const latin = [...text.toLowerCase()].map((c) => LATIN[c] ?? c).join('');
  return (
    latin
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      .replace(/-+$/, '') || 'document'
  );
}

export function assertPdf(file: UploadedDocumentFile | undefined) {
  if (!file?.buffer?.length) {
    throw new BadRequestException({
      reason: 'file-missing',
      message: 'Attach a PDF file.',
    });
  }
  if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new BadRequestException({
      reason: 'not-pdf',
      message: 'The file is not a PDF.',
    });
  }
}

// Saves the PDF under a readable name made from the title, adding -2, -3 …
// when the name is taken. Returns the public path stored on the document.
export async function savePdf(
  file: UploadedDocumentFile,
  title: string,
): Promise<string> {
  await fs.mkdir(DOCUMENTS_DIR, { recursive: true });
  const base = slugify(title);
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${base}.pdf` : `${base}-${n}.pdf`;
    try {
      await fs.writeFile(resolve(DOCUMENTS_DIR, name), file.buffer, {
        flag: 'wx',
      });
      return DOCUMENTS_URL_PREFIX + name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`No free file name for ${base}`);
}

// Absolute path of an uploaded document, or null for anything that is not
// a file in the documents folder (external links, other folders, "..").
export function documentFilePath(publicPath: string): string | null {
  if (!publicPath?.startsWith(DOCUMENTS_URL_PREFIX)) return null;
  const absolute = resolve(
    DOCUMENTS_DIR,
    publicPath.slice(DOCUMENTS_URL_PREFIX.length),
  );
  return absolute.startsWith(DOCUMENTS_DIR + sep) ? absolute : null;
}

export async function deleteFile(publicPath: string): Promise<void> {
  const absolute = documentFilePath(publicPath);
  if (!absolute) return;
  await fs.unlink(absolute).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
