import { BadRequestException } from '@nestjs/common';
import { promises as fs } from 'fs';
import { resolve, sep } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';
import { slugify } from '../../../common/slugify';

// Member photos are served by the backend's /uploads route.
export const PHOTOS_DIR = resolve(UPLOADS_DIR, 'members');
export const PHOTOS_URL_PREFIX = '/uploads/members/';
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
// Shown by the website for members without a photo; never deleted.
const KEEP = new Set(['placeholder-image.jpg']);

export interface UploadedPhoto {
  buffer: Buffer;
  originalname: string;
  size: number;
}

// The file type from its first bytes, so a renamed file cannot pass.
export function photoExtension(buffer: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'jpg';
  }
  if (
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'png';
  }
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function assertPhoto(photo: UploadedPhoto) {
  if (!photo?.buffer?.length || !photoExtension(photo.buffer)) {
    throw new BadRequestException({
      reason: 'not-image',
      message: 'The photo must be a JPG, PNG or WebP image.',
    });
  }
}

// Saves the photo under a name made from the member's name (in Latin
// letters, like the existing ones), adding -2, -3 … when it is taken.
export async function savePhoto(
  photo: UploadedPhoto,
  name: string,
): Promise<string> {
  const ext = photoExtension(photo.buffer);
  await fs.mkdir(PHOTOS_DIR, { recursive: true });
  const base = slugify(name, 'member');
  for (let n = 1; n < 1000; n++) {
    const file = n === 1 ? `${base}.${ext}` : `${base}-${n}.${ext}`;
    try {
      await fs.writeFile(resolve(PHOTOS_DIR, file), photo.buffer, {
        flag: 'wx',
      });
      return PHOTOS_URL_PREFIX + file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`No free file name for ${base}`);
}

// Absolute path of an uploaded photo, or null for anything outside the
// members folder and for the shared placeholder.
export function photoFilePath(publicPath: string | undefined): string | null {
  if (!publicPath?.startsWith(PHOTOS_URL_PREFIX)) return null;
  const name = publicPath.slice(PHOTOS_URL_PREFIX.length);
  const absolute = resolve(PHOTOS_DIR, name);
  if (!absolute.startsWith(PHOTOS_DIR + sep) || KEEP.has(name)) return null;
  return absolute;
}

export async function deletePhoto(publicPath: string | undefined) {
  const absolute = photoFilePath(publicPath);
  if (!absolute) return;
  await fs.unlink(absolute).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
