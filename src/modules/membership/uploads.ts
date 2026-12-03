import { NotFoundException } from '@nestjs/common';
import { resolve, sep } from 'path';
import { UPLOADS_DIR } from '../../common/paths';

// Application documents (website PDFs and paper scans) live here. They hold
// personal data, so they are only served through the admin endpoints.
export const APPLICATIONS_DIR = resolve(UPLOADS_DIR, 'applications');

// Absolute path of a file stored as a path relative to the uploads folder.
// Refuses anything outside the applications folder.
export function resolveUploadPath(relativePath: string): string {
  const absolute = resolve(UPLOADS_DIR, relativePath ?? '');
  if (!absolute.startsWith(APPLICATIONS_DIR + sep)) {
    throw new NotFoundException('File not found');
  }
  return absolute;
}
