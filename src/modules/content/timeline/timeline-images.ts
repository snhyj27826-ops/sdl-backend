import { BadRequestException } from '@nestjs/common';
import { UploadArea } from '../../../common/upload-area';
import { photoExtension, UploadedPhoto } from '../organization/member-photos';

// Pictures of history entries, served by the backend's /uploads route.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Public images in uploads/timeline; hidden entries' in uploads/hidden/timeline.
export const IMAGE_FILES = new UploadArea('timeline');

export function assertImage(image: UploadedPhoto) {
  if (!image?.buffer?.length || !photoExtension(image.buffer)) {
    throw new BadRequestException({
      reason: 'not-image',
      message: 'The image must be a JPG, PNG or WebP file.',
    });
  }
}

// Saves the image under a name made from the entry's English title (in Latin
// letters), adding -2, -3 … when it is taken; in the hidden folder for an
// entry not on the website.
export function saveImage(
  image: UploadedPhoto,
  title: string,
  hidden = false,
): Promise<string> {
  return IMAGE_FILES.save(
    image.buffer,
    title,
    photoExtension(image.buffer)!,
    hidden,
    'history',
  );
}

export function deleteImage(path: string | undefined) {
  return IMAGE_FILES.delete(path);
}

// Entries added before sdl-admin stored the path without its leading slash
// ("uploads/timeline/a.png"); the website reads both.
export function normalizeImagePath(path: string | undefined | null) {
  return path?.startsWith('uploads/') ? `/${path}` : path || undefined;
}
