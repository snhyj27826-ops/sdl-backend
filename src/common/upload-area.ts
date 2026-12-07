import { NotFoundException, StreamableFile } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import { basename, extname, resolve, sep } from 'path';
import { UPLOADS_DIR } from './paths';
import { slugify } from './slugify';

// Files of hidden website content live here, outside the public folders.
// nginx and the backend both refuse /uploads/hidden/, and each file also has
// a random name, so a hidden file cannot be opened by guessing its address.
export const HIDDEN_DIR = resolve(UPLOADS_DIR, 'hidden');
export const HIDDEN_URL_PREFIX = '/uploads/hidden/';

const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

// A kind of uploaded website file (documents, officials' photos): a public
// folder under /uploads/<folder>/ and a hidden one under /uploads/hidden/<folder>/.
export class UploadArea {
  readonly publicDir: string;
  readonly publicPrefix: string;
  readonly hiddenDir: string;
  readonly hiddenPrefix: string;

  constructor(
    folder: string,
    // Names in the public folder that are never moved or deleted.
    private readonly keep: ReadonlySet<string> = new Set(),
  ) {
    this.publicDir = resolve(UPLOADS_DIR, folder);
    this.publicPrefix = `/uploads/${folder}/`;
    this.hiddenDir = resolve(HIDDEN_DIR, folder);
    this.hiddenPrefix = `${HIDDEN_URL_PREFIX}${folder}/`;
  }

  isHidden(path: string | undefined): boolean {
    return !!path?.startsWith(this.hiddenPrefix);
  }

  // Absolute path of a file of this area, public or hidden, or null for
  // anything else (external links, other folders, "..", kept files).
  filePath(path: string | undefined): string | null {
    for (const [prefix, dir] of [
      [this.publicPrefix, this.publicDir],
      [this.hiddenPrefix, this.hiddenDir],
    ]) {
      if (!path?.startsWith(prefix)) continue;
      const name = path.slice(prefix.length);
      const absolute = resolve(dir, name);
      if (!absolute.startsWith(dir + sep)) return null;
      if (prefix === this.publicPrefix && this.keep.has(name)) return null;
      return absolute;
    }
    return null;
  }

  // Saves a new file. Public files get a readable name from `title`
  // (-2, -3 … when taken); hidden ones a random prefix as well. Never
  // overwrites. Returns the path to store on the record.
  async save(
    buffer: Buffer,
    title: string,
    ext: string,
    hidden: boolean,
    fallback?: string,
  ): Promise<string> {
    const dir = hidden ? this.hiddenDir : this.publicDir;
    const prefix = hidden ? this.hiddenPrefix : this.publicPrefix;
    await fs.mkdir(dir, { recursive: true });
    const slug = slugify(title, fallback);
    const base = hidden
      ? `${randomBytes(12).toString('base64url')}-${slug}`
      : slug;
    for (let n = 1; n < 1000; n++) {
      const name = n === 1 ? `${base}.${ext}` : `${base}-${n}.${ext}`;
      try {
        await fs.writeFile(resolve(dir, name), buffer, { flag: 'wx' });
        return prefix + name;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    throw new Error(`No free file name for ${base}`);
  }

  // A copy of the file in the place that matches `published`, or null when
  // it is already there (or is not a file of this area). The caller stores
  // the new path and then deletes the old file if nothing else uses it.
  async copyTo(
    path: string | undefined,
    published: boolean,
  ): Promise<string | null> {
    const source = this.filePath(path);
    if (!source || this.isHidden(path) === !published) return null;
    const buffer = await fs
      .readFile(source)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
    if (!buffer) return null;
    const ext = extname(source).slice(1);
    // The readable part of the name, without a hidden file's random prefix.
    const name = basename(source, extname(source));
    const title = this.isHidden(path) ? name.replace(/^[\w-]{16}-/, '') : name;
    return this.save(buffer, title, ext, !published);
  }

  // The file for sdl-admin's preview, public or hidden; 404 when there is
  // none. Served with nosniff, inline, under a neutral name.
  async stream(path: string | undefined): Promise<StreamableFile> {
    const absolute = this.filePath(path);
    const exists = absolute
      ? await fs
          .stat(absolute)
          .then((stat) => stat.isFile())
          .catch(() => false)
      : false;
    if (!absolute || !exists) throw new NotFoundException('File not found');
    const ext = extname(absolute).slice(1).toLowerCase();
    return new StreamableFile(createReadStream(absolute), {
      type: CONTENT_TYPES[ext] ?? 'application/octet-stream',
      disposition: `inline; filename="file.${ext}"`,
    });
  }

  async delete(path: string | undefined): Promise<void> {
    const absolute = this.filePath(path);
    if (!absolute) return;
    await fs.unlink(absolute).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
