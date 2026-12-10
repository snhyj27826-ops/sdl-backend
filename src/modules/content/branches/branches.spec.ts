import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../../test-utils/mongo-memory';
import { AdminBranchDto } from './branch.dto';
import { Branch, BranchSchema } from './branch.schema';
import {
  BranchesAdminController,
  BranchesController,
} from './branches.controller';
import { BranchesService } from './branches.service';

jest.setTimeout(120_000);

const branch = (overrides: Partial<AdminBranchDto> = {}): AdminBranchDto => ({
  nameMk: 'Општински одбор Куманово',
  nameSr: 'Општински одбор Куманово',
  nameEn: 'Kumanovo Municipal Board',
  addressMk: 'ул. Гоце Делчев 1',
  addressSr: 'ул. Гоце Делчев 1',
  addressEn: '1 Goce Delchev St.',
  contactNameMk: '',
  contactNameSr: '',
  contactNameEn: '',
  phone: '+389 31 123 456',
  email: 'Kumanovo@SDL.org.mk',
  sortOrder: 0,
  ...overrides,
});

describe('AdminBranchDto', () => {
  const errors = (body: unknown) =>
    validateSync(plainToInstance(AdminBranchDto, body) as object, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('needs the name in all three languages; the rest is optional', () => {
    expect(errors(branch())).toEqual([]);
    expect(errors({ ...branch(), phone: '', email: '' })).toEqual([]);
    expect(errors({ ...branch(), nameEn: ' ' })).not.toEqual([]);
    expect(errors({ ...branch(), phone: 'n/a' })).not.toEqual([]);
    expect(errors({ ...branch(), email: 'nope' })).not.toEqual([]);
    expect(errors({ ...branch(), sortOrder: -1 })).not.toEqual([]);
  });
});

describe('BranchesService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let service: BranchesService;

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: Branch.name, schema: BranchSchema },
    ]);
    service = new BranchesService(db.module.get(getModelToken(Branch.name)));
  });
  afterEach(() => db.clear());
  afterAll(() => db.close());

  it('shows published branches in the visitor’s language, in order', async () => {
    await service.create(branch({ sortOrder: 2 }));
    await service.create(
      branch({
        nameMk: 'Градски одбор Скопје',
        nameSr: 'Градски одбор Скопље',
        nameEn: 'Skopje City Board',
        sortOrder: 1,
        email: '',
      }),
    );
    await service.create(branch({ nameEn: 'Hidden', isPublished: false }));

    const en = await service.findPublished('en');
    expect(en.map((b) => b.name)).toEqual([
      'Skopje City Board',
      'Kumanovo Municipal Board',
    ]);
    expect(en[1]).toMatchObject({
      address: '1 Goce Delchev St.',
      contactName: '',
      email: 'kumanovo@sdl.org.mk',
    });
    expect(en[0].email).toBe('');
    expect((await service.findPublished('sr'))[0].name).toBe(
      'Градски одбор Скопље',
    );
    expect(await service.findAll()).toHaveLength(3);
  });

  it('refuses a text given in only some languages', async () => {
    await expect(service.create(branch({ addressEn: '' }))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('updates and deletes', async () => {
    const created = await service.create(branch());
    const id = String(created._id);
    const updated = await service.update(
      id,
      branch({ phone: '', isPublished: false }),
    );
    expect(updated.phone).toBeUndefined();
    expect(updated.isPublished).toBe(false);
    await expect(service.update('x', branch())).rejects.toThrow(
      NotFoundException,
    );
    expect(await service.remove(id)).toEqual({ deleted: true });
    await expect(service.remove(id)).rejects.toThrow(NotFoundException);
  });
});

describe('BranchesAdminController', () => {
  it('needs the branches permission', () => {
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, BranchesAdminController),
    ).toEqual(['branches']);
  });
});

describe('branch controllers', () => {
  it('hand each request to the service', async () => {
    const service = {
      findPublished: jest.fn().mockResolvedValue([]),
      findAll: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ _id: 'n' }),
      update: jest.fn().mockResolvedValue({ _id: 'a' }),
      remove: jest.fn().mockResolvedValue({ deleted: true }),
    } as unknown as BranchesService;

    expect(
      await new BranchesController(service).findPublished({ locale: 'sr' }),
    ).toEqual([]);
    expect(service.findPublished).toHaveBeenCalledWith('sr');

    const admin = new BranchesAdminController(service);
    expect(await admin.findAll()).toEqual([]);
    expect(await admin.create(branch())).toEqual({ _id: 'n' });
    expect(await admin.update('a', branch())).toEqual({ _id: 'a' });
    expect(await admin.remove('a')).toEqual({ deleted: true });
    expect(service.update).toHaveBeenCalledWith('a', branch());
  });
});
