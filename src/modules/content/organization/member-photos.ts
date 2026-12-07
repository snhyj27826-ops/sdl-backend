import { BadRequestException } from '@nestjs/common';
import { resolve } from 'path';
import { UPLOADS_DIR } from '../../../common/paths';
import { UploadArea } from '../../../common/upload-area';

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

// Public photos in uploads/members; hidden officials' in
// uploads/hidden/members.
export const PHOTO_FILES = new UploadArea('members', KEEP);

// Saves the photo under a name made from the member's name (in Latin
// letters, like the existing ones), adding -2, -3 … when it is taken; in the
// hidden folder for an official not on the website.
export function savePhoto(
  photo: UploadedPhoto,
  name: string,
  hidden = false,
): Promise<string> {
  return PHOTO_FILES.save(
    photo.buffer,
    name,
    photoExtension(photo.buffer)!,
    hidden,
    'member',
  );
}

// Absolute path of an uploaded photo, public or hidden, or null for
// anything outside the members folders and for the shared placeholder.
export function photoFilePath(publicPath: string | undefined): string | null {
  return PHOTO_FILES.filePath(publicPath);
}

export function deletePhoto(publicPath: string | undefined) {
  return PHOTO_FILES.delete(publicPath);
}
