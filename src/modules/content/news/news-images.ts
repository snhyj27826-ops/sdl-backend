import { BadRequestException } from '@nestjs/common';
import sharp = require('sharp');
import { UploadArea } from '../../../common/upload-area';
import { photoExtension } from '../organization/member-photos';

// Phone photos are often 3–5 MB; they are made smaller before saving.
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_GALLERY = 40;
// Files in one gallery upload.
export const MAX_FILES = 20;

// The picture shown on the article page and in the full-screen gallery.
const LARGE = 1920;
// Cards, gallery thumbnails and link previews (Facebook wants 600 px or more).
export const THUMB = 800;
const QUALITY = 82;

// Public pictures in uploads/news; those of unpublished articles in
// uploads/hidden/news.
export const NEWS_FILES = new UploadArea('news');

export interface UploadedImage {
  buffer: Buffer;
  originalname: string;
  size: number;
}

// One picture of an article, saved in two sizes.
export interface NewsImageFiles {
  url: string;
  thumb: string;
  width: number;
  height: number;
  // Of the large file, in bytes.
  size: number;
  thumbSize: number;
}

export function assertImage(image: UploadedImage) {
  if (!image?.buffer?.length || !photoExtension(image.buffer)) {
    throw new BadRequestException({
      reason: 'not-image',
      message: 'Pictures must be JPG, PNG or WebP files.',
    });
  }
}

// Turns the photo upright (phones store the rotation separately), makes it
// no larger than needed and saves it as JPEG, without the camera's metadata
// (GPS position, device). `name` gives the file its readable name.
export async function saveImage(
  buffer: Buffer,
  name: string,
  hidden: boolean,
): Promise<NewsImageFiles> {
  const resize = (max: number) =>
    sharp(buffer, { failOn: 'error' })
      .rotate()
      .resize(max, max, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });

  let large: Awaited<ReturnType<typeof resize>>;
  let thumb: Awaited<ReturnType<typeof resize>>;
  try {
    [large, thumb] = await Promise.all([resize(LARGE), resize(THUMB)]);
  } catch {
    throw new BadRequestException({
      reason: 'not-image',
      message: 'The picture could not be read.',
    });
  }

  const url = await NEWS_FILES.save(large.data, name, 'jpg', hidden, 'news');
  try {
    const thumbPath = await NEWS_FILES.save(
      thumb.data,
      `${name}-small`,
      'jpg',
      hidden,
      'news',
    );
    return {
      url,
      thumb: thumbPath,
      width: large.info.width,
      height: large.info.height,
      size: large.info.size,
      thumbSize: thumb.info.size,
    };
  } catch (error) {
    await NEWS_FILES.delete(url);
    throw error;
  }
}

export async function deleteImage(image: Partial<NewsImageFiles> | undefined) {
  if (!image) return;
  await NEWS_FILES.delete(image.url);
  await NEWS_FILES.delete(image.thumb);
}

// Copies both files to the folder that matches `published`. Returns the new
// paths, or null when they are already there. The caller stores the new
// paths and then deletes the old files.
export async function moveImage<T extends NewsImageFiles>(
  image: T,
  published: boolean,
): Promise<T | null> {
  const url = await NEWS_FILES.copyTo(image.url, published);
  if (!url) return null;
  const thumb = await NEWS_FILES.copyTo(image.thumb, published);
  return { ...image, url, thumb: thumb ?? image.thumb };
}
