import { BadRequestException } from '@nestjs/common';
import { resolve } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';
import { slugify } from '../../../common/slugify';
import { UploadArea } from '../../../common/upload-area';

export { slugify };

// Published documents are served from /uploads/documents by nginx.
export const DOCUMENTS_DIR = resolve(UPLOADS_DIR, 'documents');
export const DOCUMENTS_URL_PREFIX = '/uploads/documents/';
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export interface UploadedDocumentFile {
  buffer: Buffer;
  originalname: string;
  size: number;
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

// Public PDFs in uploads/documents; hidden ones in uploads/hidden/documents.
export const DOCUMENT_FILES = new UploadArea('documents');

// Saves the PDF under a readable name made from the title (-2, -3 … when
// taken), in the hidden folder for a document not on the website. Returns
// the path stored on the document.
export function savePdf(
  file: UploadedDocumentFile,
  title: string,
  hidden = false,
): Promise<string> {
  return DOCUMENT_FILES.save(file.buffer, title, 'pdf', hidden);
}

// Absolute path of an uploaded document, public or hidden, or null for
// anything else (external links, other folders, "..").
export function documentFilePath(publicPath: string): string | null {
  return DOCUMENT_FILES.filePath(publicPath);
}

export function deleteFile(publicPath: string): Promise<void> {
  return DOCUMENT_FILES.delete(publicPath);
}
