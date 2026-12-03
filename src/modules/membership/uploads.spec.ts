import { NotFoundException } from '@nestjs/common';
import { join } from 'path';
import { UPLOADS_DIR } from '../../common/paths';
import { APPLICATIONS_DIR, resolveUploadPath } from './uploads';

describe('resolveUploadPath', () => {
  it('resolves files inside the applications folder', () => {
    expect(APPLICATIONS_DIR).toBe(join(UPLOADS_DIR, 'applications'));
    expect(resolveUploadPath('applications/Ana-1/ana.pdf')).toBe(
      join(UPLOADS_DIR, 'applications/Ana-1/ana.pdf'),
    );
  });

  it.each([
    'applications/../members/photo.jpg',
    '../../etc/passwd',
    '/etc/passwd',
    'applications',
    'members/photo.jpg',
    undefined,
  ])('refuses %s', (path) => {
    expect(() => resolveUploadPath(path)).toThrow(NotFoundException);
  });
});
