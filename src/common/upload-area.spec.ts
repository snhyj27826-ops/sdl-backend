import { NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { join } from 'path';
import { HIDDEN_DIR, UploadArea } from './upload-area';
import { UPLOADS_DIR } from './paths';

// Keeps the real uploads folder out of the tests.
jest.mock('./paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-upload-area-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

describe('UploadArea', () => {
  const area = new UploadArea('things', new Set(['keep.jpg']));
  afterEach(() => fs.rm(UPLOADS_DIR, { recursive: true, force: true }));

  it('knows its public and hidden paths, and nothing else', () => {
    expect(area.filePath('/uploads/things/a.pdf')).toBe(
      join(UPLOADS_DIR, 'things', 'a.pdf'),
    );
    expect(area.filePath('/uploads/hidden/things/a.pdf')).toBe(
      join(HIDDEN_DIR, 'things', 'a.pdf'),
    );
    expect(area.filePath('/uploads/things/keep.jpg')).toBeNull();
    expect(area.filePath('/uploads/hidden/things/../../x')).toBeNull();
    expect(area.filePath('/uploads/other/a.pdf')).toBeNull();
    expect(area.filePath(undefined)).toBeNull();
    expect(area.isHidden(undefined)).toBe(false);
  });

  it('gives hidden files a random prefix and never reuses a name', async () => {
    const a = await area.save(Buffer.from('a'), 'Статут', 'pdf', true);
    const b = await area.save(Buffer.from('b'), 'Статут', 'pdf', true);
    expect(a).toMatch(/^\/uploads\/hidden\/things\/[\w-]{16}-statut\.pdf$/);
    expect(b).not.toBe(a);
    expect(await area.save(Buffer.from('c'), 'Статут', 'pdf', false)).toBe(
      '/uploads/things/statut.pdf',
    );
  });

  it('copies only files that are in the wrong place and still exist', async () => {
    const shown = await area.save(Buffer.from('x'), 'a', 'pdf', false);
    expect(await area.copyTo(shown, true)).toBeNull();
    expect(await area.copyTo('/uploads/things/missing.pdf', false)).toBeNull();
    expect(await area.copyTo('https://example.com/a.pdf', false)).toBeNull();
    const hidden = await area.copyTo(shown, false);
    expect(hidden).toMatch(/^\/uploads\/hidden\/things\/[\w-]{16}-a\.pdf$/);
    // Back to the readable public name (the original is still there: -2).
    expect(await area.copyTo(hidden!, true)).toBe('/uploads/things/a-2.pdf');
  });

  it('deletes quietly when the file is already gone, and 404s a missing stream', async () => {
    await expect(
      area.delete('/uploads/things/gone.pdf'),
    ).resolves.toBeUndefined();
    await expect(area.delete('/etc/passwd')).resolves.toBeUndefined();
    await expect(area.stream('/uploads/things/gone.pdf')).rejects.toThrow(
      NotFoundException,
    );
    const odd = await area.save(Buffer.from('x'), 'a', 'bin', false);
    expect((await area.stream(odd)).getHeaders().type).toBe(
      'application/octet-stream',
    );
  });
});
