import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { promises as fs } from 'fs';
import { Model } from 'mongoose';
import { join } from 'path';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Permission } from '../../auth/roles.enum';
import { documentFilePath, DOCUMENTS_DIR, slugify } from './document-files';
import { HIDDEN_DIR } from '../../../common/upload-area';
import { StreamableFile } from '@nestjs/common';
import { PublicDocument, PublicDocumentSchema } from './document.schema';
import { DocumentsAdminController } from './documents-admin.controller';
import { DocumentsAdminService } from './documents-admin.service';

// Keeps the real uploads folder out of the tests.
jest.mock('../../../common/paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-documents-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

jest.setTimeout(120_000);

const pdf = (text = 'x') => ({
  buffer: Buffer.from(`%PDF-1.7 ${text}`),
  originalname: 'Статут.pdf',
  size: 10,
});

const fields = {
  titleMk: 'Статут на СДЛ',
  titleSr: 'Статут СДЛ-а',
  titleEn: 'SDL Statute',
  category: 'statute' as const,
  lastUpdated: '2026-11-01',
};

const exists = (path: string) =>
  fs.access(documentFilePath(path)!).then(
    () => true,
    () => false,
  );

describe('slugify', () => {
  it.each([
    ['Изборен законик', 'izboren-zakonik'],
    [
      'Закон за заштита на личните податоци',
      'zakon-za-zashtita-na-lichnite-podatoci',
    ],
    ['Ѓорѓе Ќуќе Џамлија Ѕвезда', 'gjorgje-kjukje-dzhamlija-dzvezda'],
    ['Ђорђе Ћирић љубав њива', 'djordje-ciric-ljubav-njiva'],
    ['Програма 2026!', 'programa-2026'],
    ['???', 'document'],
  ])('%s → %s', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });
});

describe('documentFilePath', () => {
  it('accepts only files inside the documents folder', () => {
    expect(documentFilePath('/uploads/documents/a.pdf')).toBe(
      join(DOCUMENTS_DIR, 'a.pdf'),
    );
    expect(documentFilePath('/uploads/documents/../members/a.jpg')).toBeNull();
    expect(documentFilePath('/uploads/members/a.jpg')).toBeNull();
    expect(documentFilePath('https://example.com/a.pdf')).toBeNull();
    expect(documentFilePath('/uploads/documents/')).toBeNull();
    expect(documentFilePath('/uploads/hidden/documents/a.pdf')).toBe(
      join(HIDDEN_DIR, 'documents', 'a.pdf'),
    );
    expect(
      documentFilePath('/uploads/hidden/documents/../../documents/a.pdf'),
    ).toBeNull();
    expect(documentFilePath('/uploads/hidden/members/a.jpg')).toBeNull();
  });
});

describe('DocumentsAdminService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let documents: Model<PublicDocument>;
  let service: DocumentsAdminService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: PublicDocument.name, schema: PublicDocumentSchema },
    ]);
    documents = db.module.get(getModelToken(PublicDocument.name));
    service = new DocumentsAdminService(documents);
  });
  afterEach(async () => {
    await db.clear();
    await fs.rm(DOCUMENTS_DIR, { recursive: true, force: true });
    await fs.rm(HIDDEN_DIR, { recursive: true, force: true });
  });
  afterAll(() => db.close());

  it('saves the PDF under a name from the Macedonian title', async () => {
    const doc = await service.create(fields, pdf());

    expect(doc).toMatchObject({
      path: '/uploads/documents/statut-na-sdl.pdf',
      format: 'pdf',
      title: { mk: 'Статут на СДЛ', sr: 'Статут СДЛ-а', en: 'SDL Statute' },
      category: 'statute',
      isPublished: true,
    });
    expect(doc.lastUpdated).toEqual(new Date('2026-11-01'));
    expect(await fs.readFile(documentFilePath(doc.path)!, 'latin1')).toBe(
      '%PDF-1.7 x',
    );
  });

  it('never overwrites a file with the same name', async () => {
    const a = await service.create(fields, pdf('a'));
    const b = await service.create(fields, pdf('b'));

    expect(b.path).toBe('/uploads/documents/statut-na-sdl-2.pdf');
    expect(await fs.readFile(documentFilePath(a.path)!, 'latin1')).toBe(
      '%PDF-1.7 a',
    );
  });

  it('refuses a missing file or one that is not a PDF', async () => {
    await expect(service.create(fields, undefined)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.create(fields, {
        buffer: Buffer.from('MZ fake'),
        originalname: 'a.pdf',
        size: 7,
      }),
    ).rejects.toThrow(/not a PDF/);
    expect(await documents.countDocuments()).toBe(0);
  });

  it('lists every document, unpublished too, newest first, with all titles', async () => {
    await service.create(
      { ...fields, titleMk: 'Стар', lastUpdated: '2020-01-01' },
      pdf(),
    );
    await service.create(
      { ...fields, titleMk: 'Нов', isPublished: false },
      pdf(),
    );

    const list = await service.findAll();
    expect(list.map((d) => d.title.mk)).toEqual(['Нов', 'Стар']);
    expect(list[0].isPublished).toBe(false);
  });

  it('updates fields without touching the file', async () => {
    const doc = await service.create(fields, pdf());

    const updated = await service.update(
      doc._id,
      { titleEn: 'Statute', category: 'other' },
      undefined,
    );

    expect(updated).toMatchObject({
      path: doc.path,
      title: { mk: 'Статут на СДЛ', sr: 'Статут СДЛ-а', en: 'Statute' },
      isPublished: true,
      category: 'other',
    });
    expect(await exists(doc.path)).toBe(true);
  });

  it('replaces the file and deletes the old one', async () => {
    const doc = await service.create(fields, pdf('old'));

    const updated = await service.update(
      doc._id,
      { titleMk: 'Нов статут' },
      pdf('new'),
    );

    expect(updated.path).toBe('/uploads/documents/nov-statut.pdf');
    expect(await exists(doc.path)).toBe(false);
    expect(await fs.readFile(documentFilePath(updated.path)!, 'latin1')).toBe(
      '%PDF-1.7 new',
    );
  });

  it('keeps an old file that another document still uses', async () => {
    const doc = await service.create(fields, pdf());
    await documents.create({
      path: doc.path,
      format: 'pdf',
      title: { mk: 'Копија', sr: 'Копија', en: 'Copy' },
      lastUpdated: new Date(),
    });

    await service.update(doc._id, {}, pdf('new'));

    expect(await exists(doc.path)).toBe(true);
  });

  it('refuses a replacement that is not a PDF and keeps everything', async () => {
    const doc = await service.create(fields, pdf());
    await expect(
      service.update(
        doc._id,
        { titleMk: 'X' },
        { buffer: Buffer.from('nope'), originalname: 'a', size: 4 },
      ),
    ).rejects.toThrow(BadRequestException);
    const [stored] = await service.findAll();
    expect(stored.title.mk).toBe('Статут на СДЛ');
    expect(await exists(doc.path)).toBe(true);
  });

  it('deletes the document and its file', async () => {
    const doc = await service.create(fields, pdf());

    await expect(service.remove(doc._id)).resolves.toEqual({ deleted: true });

    expect(await documents.countDocuments()).toBe(0);
    expect(await exists(doc.path)).toBe(false);
  });

  it('leaves files outside the documents folder alone', async () => {
    const external = await documents.create({
      path: 'https://example.com/law.pdf',
      format: 'pdf',
      title: { mk: 'Закон', sr: 'Закон', en: 'Law' },
      lastUpdated: new Date(),
    });
    await expect(service.remove(String(external._id))).resolves.toEqual({
      deleted: true,
    });
  });

  const readAll = (pathOrDir: string) =>
    fs.readdir(pathOrDir).catch(() => [] as string[]);
  const HIDDEN_DOCS = join(HIDDEN_DIR, 'documents');

  it('keeps the file of a hidden document out of the public folder', async () => {
    const doc = await service.create({ ...fields, isPublished: false }, pdf());

    expect(doc.path).toMatch(
      /^\/uploads\/hidden\/documents\/[\w-]{16}-statut-na-sdl\.pdf$/,
    );
    expect(await readAll(DOCUMENTS_DIR)).toEqual([]);
    expect(await exists(doc.path)).toBe(true);
  });

  it('moves the file out when hiding and back when publishing', async () => {
    const doc = await service.create(fields, pdf('content'));

    const hidden = await service.update(
      doc._id,
      { isPublished: false },
      undefined,
    );
    expect(hidden.path).toMatch(/^\/uploads\/hidden\/documents\//);
    expect(await exists(doc.path)).toBe(false);
    expect(await fs.readFile(documentFilePath(hidden.path)!, 'latin1')).toBe(
      '%PDF-1.7 content',
    );

    const shown = await service.update(
      doc._id,
      { isPublished: true },
      undefined,
    );
    expect(shown.path).toBe('/uploads/documents/statut-na-sdl.pdf');
    expect(await readAll(HIDDEN_DOCS)).toEqual([]);
    expect(await exists(shown.path)).toBe(true);

    // Other changes leave the file where it is.
    const renamed = await service.update(doc._id, { titleEn: 'x' }, undefined);
    expect(renamed.path).toBe(shown.path);
  });

  it('saves a replacement for a hidden document in the hidden folder', async () => {
    const doc = await service.create({ ...fields, isPublished: false }, pdf());
    const updated = await service.update(doc._id, {}, pdf('new'));
    expect(updated.path).toMatch(/^\/uploads\/hidden\/documents\//);
    expect(await readAll(DOCUMENTS_DIR)).toEqual([]);
    expect(await readAll(HIDDEN_DOCS)).toHaveLength(1);
  });

  it('keeps a public file that another published document uses', async () => {
    const doc = await service.create(fields, pdf());
    await documents.create({
      ...(await documents.findById(doc._id).lean()),
      _id: undefined,
    });

    await service.update(doc._id, { isPublished: false }, undefined);

    expect(await exists(doc.path)).toBe(true);
    expect(await readAll(HIDDEN_DOCS)).toHaveLength(1);
  });

  it('streams the PDF to sdl-admin, hidden or not', async () => {
    const doc = await service.create({ ...fields, isPublished: false }, pdf());
    const file = await service.file(doc._id);
    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders()).toMatchObject({ type: 'application/pdf' });

    await fs.rm(HIDDEN_DIR, { recursive: true, force: true });
    await expect(service.file(doc._id)).rejects.toThrow(NotFoundException);
    const external = await documents.create({
      ...(await documents.findById(doc._id).lean()),
      _id: undefined,
      path: 'https://example.com/a.pdf',
    });
    await expect(service.file(String(external._id))).rejects.toThrow(
      NotFoundException,
    );
  });

  it('moves files hidden before this change, once, at startup', async () => {
    const shown = await service.create(fields, pdf('a'));
    const hiddenDoc = await service.create(
      { ...fields, titleMk: 'Скриен' },
      pdf('b'),
    );
    // Hidden the old way: the flag changed, the file stayed public.
    await documents.updateOne(
      { _id: hiddenDoc._id },
      { $set: { isPublished: false } },
    );

    await service.onApplicationBootstrap();

    const after = await documents.findById(hiddenDoc._id).lean();
    expect(after!.path).toMatch(
      /^\/uploads\/hidden\/documents\/[\w-]{16}-skrien\.pdf$/,
    );
    expect(await exists(hiddenDoc.path)).toBe(false);
    expect((await documents.findById(shown._id).lean())!.path).toBe(shown.path);
    expect(await service.placeFiles()).toBe(0);
  });

  it('answers 404 for unknown or malformed ids', async () => {
    await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    await expect(
      service.update('6aeb7ead45973b74d0408935', {}, undefined),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('DocumentsAdminController', () => {
  it('needs the documents permission and delegates', async () => {
    expect(
      new Reflector().get(PERMISSIONS_KEY, DocumentsAdminController),
    ).toEqual([Permission.Documents]);
    const service = {
      findAll: jest.fn().mockResolvedValue('all'),
      create: jest.fn().mockResolvedValue('created'),
      update: jest.fn().mockResolvedValue('updated'),
      remove: jest.fn().mockResolvedValue('removed'),
      file: jest.fn().mockResolvedValue('file'),
    };
    const controller = new DocumentsAdminController(service as never);
    expect(await controller.file('id1')).toBe('file');
    expect(service.file).toHaveBeenCalledWith('id1');
    const file = pdf();

    expect(await controller.findAll()).toBe('all');
    expect(await controller.create(fields, file)).toBe('created');
    expect(service.create).toHaveBeenCalledWith(fields, file);
    expect(await controller.update('id1', { titleEn: 'x' })).toBe('updated');
    expect(service.update).toHaveBeenCalledWith(
      'id1',
      { titleEn: 'x' },
      undefined,
    );
    expect(await controller.remove('id1')).toBe('removed');
  });
});
