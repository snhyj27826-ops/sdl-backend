import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { promises as fs } from 'fs';
import { Model } from 'mongoose';
import { join } from 'path';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { Permission } from '../../auth/roles.enum';
import {
  AdminOrganizationMemberDto,
  UpdateAdminOrganizationMemberDto,
} from './dto/admin-organization-member.dto';
import { photoExtension, photoFilePath, PHOTOS_DIR } from './member-photos';
import { HIDDEN_DIR } from '../../../common/upload-area';
import { OrganizationAdminController } from './organization-admin.controller';
import { OrganizationAdminService } from './organization-admin.service';
import {
  OrganizationMember,
  OrganizationMemberSchema,
} from './organization-member.schema';

// Keeps the real uploads folder out of the tests.
jest.mock('../../../common/paths', () => ({
  UPLOADS_DIR: require('path').join(
    require('os').tmpdir(),
    `sdl-organization-test-${process.pid}`,
  ),
  ASSETS_DIR: '',
}));

jest.setTimeout(120_000);

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WEBPVP8 '),
]);
const photo = (buffer = JPG) => ({
  buffer,
  originalname: 'a.jpg',
  size: buffer.length,
});

const fields: AdminOrganizationMemberDto = {
  fullNameMk: 'Саша Богдановиќ',
  fullNameSr: 'Саша Богдановић',
  fullNameEn: 'Sasha Bogdanovic',
  professionMk: 'Претседател',
  professionSr: 'Председник',
  professionEn: 'President',
  biographyMk: 'Био **мк**',
  biographySr: 'Био ср',
  biographyEn: 'Bio en',
  category: ['president'],
  sortOrder: 1,
};

const exists = (path: string) =>
  fs.access(photoFilePath(path)!).then(
    () => true,
    () => false,
  );

describe('photo checks', () => {
  it('knows JPG, PNG and WebP by their first bytes', () => {
    expect(photoExtension(JPG)).toBe('jpg');
    expect(photoExtension(PNG)).toBe('png');
    expect(photoExtension(WEBP)).toBe('webp');
    expect(photoExtension(Buffer.from('GIF89a'))).toBeNull();
    expect(photoExtension(Buffer.from('%PDF-1.7'))).toBeNull();
  });

  it('never points outside the members folder or at the placeholder', () => {
    expect(photoFilePath('/uploads/members/a.jpg')).toBe(
      join(PHOTOS_DIR, 'a.jpg'),
    );
    expect(photoFilePath('/uploads/members/placeholder-image.jpg')).toBeNull();
    expect(photoFilePath('/uploads/members/../documents/a.pdf')).toBeNull();
    expect(photoFilePath('/uploads/documents/a.pdf')).toBeNull();
    expect(photoFilePath(undefined)).toBeNull();
  });
});

describe('AdminOrganizationMemberDto', () => {
  const check = (cls: new () => object, body: Record<string, unknown>) =>
    validateSync(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('reads form fields: one category or several, numbers and booleans as text', () => {
    const form = {
      ...fields,
      category: 'president',
      sortOrder: '3',
      isPublished: 'false',
    };
    const dto = plainToInstance(AdminOrganizationMemberDto, form);
    expect(check(AdminOrganizationMemberDto, form)).toEqual([]);
    expect(dto.category).toEqual(['president']);
    expect(dto.sortOrder).toBe(3);
    expect(dto.isPublished).toBe(false);
    expect(
      check(AdminOrganizationMemberDto, {
        ...fields,
        category: ['central-committee', 'executive-committee'],
      }),
    ).toEqual([]);
  });

  it('requires every text in all three languages and a known category', () => {
    const fails = (body: Record<string, unknown>) =>
      check(AdminOrganizationMemberDto, body).length > 0;
    expect(fails({ ...fields, biographyEn: '  ' })).toBe(true);
    expect(fails({ ...fields, fullNameSr: undefined })).toBe(true);
    expect(fails({ ...fields, category: [] })).toBe(true);
    expect(fails({ ...fields, category: ['king'] })).toBe(true);
    expect(fails({ ...fields, sortOrder: 'x' })).toBe(true);
    expect(fails({ ...fields, photo: '/etc/passwd' })).toBe(true);
  });

  it('allows partial updates', () => {
    expect(check(UpdateAdminOrganizationMemberDto, { sortOrder: '5' })).toEqual(
      [],
    );
    expect(
      check(UpdateAdminOrganizationMemberDto, { professionMk: '' }),
    ).not.toEqual([]);
  });
});

describe('OrganizationAdminService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let members: Model<OrganizationMember>;
  let service: OrganizationAdminService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: OrganizationMember.name, schema: OrganizationMemberSchema },
    ]);
    members = db.module.get(getModelToken(OrganizationMember.name));
    service = new OrganizationAdminService(members);
  });
  afterEach(async () => {
    await db.clear();
    await fs.rm(PHOTOS_DIR, { recursive: true, force: true });
    await fs.rm(HIDDEN_DIR, { recursive: true, force: true });
  });
  afterAll(() => db.close());

  it('creates a member with a photo named after the English name', async () => {
    const member = await service.create(fields, photo());

    expect(member).toMatchObject({
      fullName: {
        mk: 'Саша Богдановиќ',
        sr: 'Саша Богдановић',
        en: 'Sasha Bogdanovic',
      },
      profession: { en: 'President' },
      biography: { mk: 'Био **мк**' },
      category: ['president'],
      photo: '/uploads/members/sasha-bogdanovic.jpg',
      sortOrder: 1,
      isPublished: true,
    });
    expect(await exists(member.photo!)).toBe(true);
  });

  it('creates a member without a photo, and keeps the file type of PNG and WebP', async () => {
    expect((await service.create(fields, undefined)).photo).toBeNull();
    expect((await service.create(fields, photo(PNG))).photo).toBe(
      '/uploads/members/sasha-bogdanovic.png',
    );
    expect((await service.create(fields, photo(WEBP))).photo).toBe(
      '/uploads/members/sasha-bogdanovic.webp',
    );
    expect((await service.create(fields, photo())).photo).toBe(
      '/uploads/members/sasha-bogdanovic.jpg',
    );
    expect((await service.create(fields, photo())).photo).toBe(
      '/uploads/members/sasha-bogdanovic-2.jpg',
    );
  });

  it('refuses a file that is not an image and saves nothing', async () => {
    await expect(
      service.create(fields, photo(Buffer.from('%PDF-1.7'))),
    ).rejects.toThrow(BadRequestException);
    expect(await members.countDocuments()).toBe(0);
  });

  it('lists everyone, hidden too, in website order', async () => {
    await service.create(
      { ...fields, fullNameMk: 'Б', sortOrder: 10 },
      undefined,
    );
    await service.create(
      { ...fields, fullNameMk: 'А', sortOrder: 10, isPublished: false },
      undefined,
    );
    await service.create(
      { ...fields, fullNameMk: 'В', sortOrder: 2 },
      undefined,
    );

    const list = await service.findAll();
    expect(list.map((m) => m.fullName.mk)).toEqual(['В', 'А', 'Б']);
    expect(list[1].isPublished).toBe(false);
  });

  it('updates single texts without touching the others', async () => {
    const member = await service.create(fields, photo());

    const updated = await service.update(
      member._id,
      {
        professionEn: 'Party president',
        category: ['president', 'executive-committee'],
        sortOrder: 3,
      },
      undefined,
    );

    expect(updated.profession).toEqual({
      mk: 'Претседател',
      sr: 'Председник',
      en: 'Party president',
    });
    expect(updated.category).toEqual(['president', 'executive-committee']);
    expect(updated.sortOrder).toBe(3);
    expect(updated.photo).toBe(member.photo);
  });

  it('replaces the photo and deletes the old file', async () => {
    const member = await service.create(fields, photo());

    const updated = await service.update(member._id, {}, photo(PNG));

    expect(updated.photo).toBe('/uploads/members/sasha-bogdanovic.png');
    expect(await exists(member.photo!)).toBe(false);
    expect(await exists(updated.photo!)).toBe(true);
  });

  it('removes the photo', async () => {
    const member = await service.create(fields, photo());

    const updated = await service.update(
      member._id,
      { removePhoto: true },
      undefined,
    );

    expect(updated.photo).toBeNull();
    expect(await exists(member.photo!)).toBe(false);
    await expect(
      service.update(member._id, { removePhoto: true }, photo()),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps a photo another member still uses, and never deletes the placeholder', async () => {
    const member = await service.create(fields, photo());
    await members.create({
      ...(await members.findById(member._id).lean()),
      _id: undefined,
    });
    await service.remove(member._id);
    expect(await exists(member.photo!)).toBe(true);

    const placeholder = await members.create({
      fullName: { mk: 'x', sr: 'x', en: 'x' },
      profession: { mk: 'x', sr: 'x', en: 'x' },
      biography: { mk: 'x', sr: 'x', en: 'x' },
      category: ['central-committee'],
      photo: '/uploads/members/placeholder-image.jpg',
    });
    await fs.mkdir(PHOTOS_DIR, { recursive: true });
    await fs.writeFile(join(PHOTOS_DIR, 'placeholder-image.jpg'), JPG);
    await service.remove(String(placeholder._id));
    await expect(
      fs.access(join(PHOTOS_DIR, 'placeholder-image.jpg')),
    ).resolves.toBeUndefined();
  });

  it('deletes the member and the photo', async () => {
    const member = await service.create(fields, photo());

    await expect(service.remove(member._id)).resolves.toEqual({
      deleted: true,
    });

    expect(await members.countDocuments()).toBe(0);
    expect(await exists(member.photo!)).toBe(false);
  });

  it('keeps photos of hidden officials out of the public folder', async () => {
    const hidden = await service.create(
      { ...fields, isPublished: false },
      photo(PNG),
    );
    expect(hidden.photo).toMatch(
      /^\/uploads\/hidden\/members\/[\w-]{16}-sasha-bogdanovic\.png$/,
    );
    expect(await exists(hidden.photo!)).toBe(true);

    const shown = await service.update(
      hidden._id,
      { isPublished: true },
      undefined,
    );
    expect(shown.photo).toBe('/uploads/members/sasha-bogdanovic.png');
    expect(await exists(hidden.photo!)).toBe(false);

    const again = await service.update(
      shown._id,
      { isPublished: false },
      undefined,
    );
    expect(again.photo).toMatch(/^\/uploads\/hidden\/members\//);
    expect(await exists(shown.photo!)).toBe(false);

    const file = await service.photo(again._id);
    expect(file.getHeaders()).toMatchObject({ type: 'image/png' });
  });

  it('never moves the shared placeholder, and moves old hidden photos at startup', async () => {
    await fs.mkdir(PHOTOS_DIR, { recursive: true });
    await fs.writeFile(join(PHOTOS_DIR, 'placeholder-image.jpg'), JPG);
    const base = {
      fullName: { mk: 'x', sr: 'x', en: 'x' },
      profession: { mk: 'x', sr: 'x', en: 'x' },
      biography: { mk: 'x', sr: 'x', en: 'x' },
      category: ['central-committee' as const],
    };
    const placeholder = await members.create({
      ...base,
      isPublished: false,
      photo: '/uploads/members/placeholder-image.jpg',
    });
    const old = await service.create(fields, photo());
    await members.updateOne({ _id: old._id }, { $set: { isPublished: false } });
    const noPhoto = await members.create({ ...base, isPublished: false });

    await service.onApplicationBootstrap();

    expect((await members.findById(placeholder._id).lean())!.photo).toBe(
      '/uploads/members/placeholder-image.jpg',
    );
    expect((await members.findById(old._id).lean())!.photo).toMatch(
      /^\/uploads\/hidden\/members\//,
    );
    expect(await exists(old.photo!)).toBe(false);
    expect((await members.findById(noPhoto._id).lean())!.photo).toBeUndefined();
    await expect(service.photo(String(noPhoto._id))).rejects.toThrow(
      NotFoundException,
    );
  });

  it('answers 404 for unknown or malformed ids', async () => {
    await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    await expect(
      service.update('6aeb7ead45973b74d0408935', {}, undefined),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('OrganizationAdminController', () => {
  it('needs the organization permission and delegates', async () => {
    expect(
      new Reflector().get(PERMISSIONS_KEY, OrganizationAdminController),
    ).toEqual([Permission.Organization]);
    const service = {
      findAll: jest.fn().mockResolvedValue('all'),
      create: jest.fn().mockResolvedValue('created'),
      update: jest.fn().mockResolvedValue('updated'),
      remove: jest.fn().mockResolvedValue('removed'),
      photo: jest.fn().mockResolvedValue('photo'),
    };
    const controller = new OrganizationAdminController(service as never);
    expect(await controller.photo('id1')).toBe('photo');
    const file = photo();

    expect(await controller.findAll()).toBe('all');
    expect(await controller.create(fields, file)).toBe('created');
    expect(service.create).toHaveBeenCalledWith(fields, file);
    expect(await controller.update('id1', { sortOrder: 2 })).toBe('updated');
    expect(service.update).toHaveBeenCalledWith(
      'id1',
      { sortOrder: 2 },
      undefined,
    );
    expect(await controller.remove('id1')).toBe('removed');
  });
});
