import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Model } from 'mongoose';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { createMongoTestingModule } from '../../test-utils/mongo-memory';
import { ACCESS_KEY } from '../audit/accessed.decorator';
import { EmailService } from '../email/email.service';
import { CreateVolunteerDto, UpdateVolunteerDto } from './volunteer.dto';
import {
  Volunteer,
  VOLUNTEER_RETENTION_DAYS,
  VolunteerSchema,
} from './volunteer.schema';
import {
  VolunteersAdminController,
  VolunteersController,
} from './volunteers.controller';
import { VolunteersService } from './volunteers.service';

jest.setTimeout(120_000);

const form = {
  fullName: ' Марко Јовановиќ ',
  municipality: 'Куманово',
  phone: '+389 70 123 456',
  email: 'Marko@Example.com',
  interests: ['field', 'social_media'],
  message: '',
  locale: 'sr',
  consent: true,
};

const errors = (cls: new () => object, body: unknown) =>
  validateSync(plainToInstance(cls, body) as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('CreateVolunteerDto', () => {
  it('accepts the website form', () => {
    expect(errors(CreateVolunteerDto, form)).toEqual([]);
    expect(errors(CreateVolunteerDto, { ...form, interests: [] })).toEqual([]);
  });

  it('needs consent, contact details and known interests', () => {
    const fails = (body: Record<string, unknown>) =>
      errors(CreateVolunteerDto, { ...form, ...body }).length > 0;
    expect(fails({ consent: false })).toBe(true);
    expect(fails({ consent: undefined })).toBe(true);
    expect(fails({ fullName: '   ' })).toBe(true);
    expect(fails({ email: 'not-an-email' })).toBe(true);
    expect(fails({ phone: 'call me' })).toBe(true);
    expect(fails({ interests: ['hacking'] })).toBe(true);
    expect(fails({ interests: ['it', 'it'] })).toBe(true);
    expect(fails({ locale: 'de' })).toBe(true);
    expect(fails({ status: 'contacted' })).toBe(true);
    expect(fails({ message: 'x'.repeat(2001) })).toBe(true);
  });

  it('lets staff set only the status, a note and the municipality', () => {
    expect(errors(UpdateVolunteerDto, { status: 'contacted' })).toEqual([]);
    expect(errors(UpdateVolunteerDto, { municipalityCode: 'stip' })).toEqual(
      [],
    );
    expect(
      errors(UpdateVolunteerDto, { municipalityCode: 'atlantis' }),
    ).not.toEqual([]);
    expect(errors(UpdateVolunteerDto, { status: 'gone' })).not.toEqual([]);
    expect(errors(UpdateVolunteerDto, { email: 'a@b.mk' })).not.toEqual([]);
  });
});

describe('VolunteersService', () => {
  let db: Awaited<ReturnType<typeof createMongoTestingModule>>;
  let model: Model<Volunteer>;
  let service: VolunteersService;
  const sendVolunteerNotice = jest.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    db = await createMongoTestingModule([
      { name: Volunteer.name, schema: VolunteerSchema },
    ]);
    model = db.module.get(getModelToken(Volunteer.name));
    service = new VolunteersService(
      model,
      { sendVolunteerNotice } as unknown as EmailService,
      new ConfigService({ ADMIN_URL: 'https://admin.example/' }),
    );
  });
  afterEach(async () => {
    await db.clear();
    sendVolunteerNotice.mockClear();
  });
  afterAll(() => db.close());

  const create = () =>
    service.create(plainToInstance(CreateVolunteerDto, form));

  it('saves a sign-up and sends the office only a link', async () => {
    expect(await create()).toEqual({ received: true });
    const [saved] = await service.findAll();
    expect(saved).toMatchObject({
      fullName: 'Марко Јовановиќ',
      email: 'marko@example.com',
      interests: ['field', 'social_media'],
      locale: 'sr',
      status: 'new',
    });
    expect(saved.message).toBeUndefined();
    expect(saved.consentAt).toBeInstanceOf(Date);
    expect(sendVolunteerNotice).toHaveBeenCalledWith(
      'https://admin.example/volunteers',
    );
  });

  it('deletes sign-ups automatically two years after they were made', async () => {
    const indexes = await model.listIndexes();
    const ttl = indexes.find((index) => index.key?.createdAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(VOLUNTEER_RETENTION_DAYS * 86_400);
    expect(VOLUNTEER_RETENTION_DAYS).toBe(730);
  });

  it('keeps the sign-up when the email fails', async () => {
    sendVolunteerNotice.mockRejectedValueOnce(new Error('smtp down'));
    await create();
    expect(await model.countDocuments()).toBe(1);
  });

  it('updates status and note, clears an empty note, and deletes', async () => {
    await create();
    const [saved] = await service.findAll();
    const id = String(saved._id);
    expect(
      await service.update(id, { status: 'contacted', note: 'Јавен' }),
    ).toMatchObject({ status: 'contacted', note: 'Јавен' });
    expect((await service.update(id, { note: '' })).note).toBeUndefined();

    await expect(service.update('nope', {})).rejects.toThrow(NotFoundException);
    expect(await service.remove(id)).toEqual({ deleted: true });
    await expect(service.remove(id)).rejects.toThrow(NotFoundException);
  });

  it('matches the typed municipality, and prefers the dropdown code', async () => {
    await create();
    expect((await service.findAll())[0]).toMatchObject({
      municipality: 'Куманово',
      municipalityCode: 'kumanovo',
    });
    await service.create(
      plainToInstance(CreateVolunteerDto, {
        ...form,
        municipality: 'Stip',
        municipalityCode: 'stip',
      }),
    );
    await service.create(
      plainToInstance(CreateVolunteerDto, { ...form, municipality: 'Скопје' }),
    );
    const unmatched = (await service.findAll()).find(
      (v) => v.municipality === 'Скопје',
    );
    expect(unmatched?.municipalityCode).toBeUndefined();
    expect(
      (await service.findAll()).filter((v) => v.municipalityCode === 'stip'),
    ).toHaveLength(1);
  });

  it('shows, changes and deletes only sign-ups in the scope', async () => {
    await create();
    const [saved] = await service.findAll();
    const id = String(saved._id);
    const kumanovo = { all: false, municipalities: ['kumanovo'] };
    const bitola = { all: false, municipalities: ['bitola'] };

    expect(await service.findAll(bitola)).toEqual([]);
    expect(await service.findAll({ all: false, municipalities: [] })).toEqual(
      [],
    );
    expect(await service.findAll(kumanovo)).toHaveLength(1);
    await expect(
      service.update(id, { status: 'contacted' }, bitola),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.update(id, { municipalityCode: 'bitola' }, kumanovo),
    ).rejects.toThrow(ForbiddenException);
    expect(
      await service.update(id, { municipalityCode: 'bitola' }),
    ).toMatchObject({ municipalityCode: 'bitola', municipality: 'Битола' });
    await expect(service.remove(id, kumanovo)).rejects.toThrow(
      NotFoundException,
    );
    expect(await service.remove(id, bitola)).toEqual({ deleted: true });
  });
});

describe('VolunteersAdminController', () => {
  it('needs the volunteers permission and logs every view', () => {
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, VolunteersAdminController),
    ).toEqual(['volunteers']);
    const access = Reflect.getMetadata(
      ACCESS_KEY,
      VolunteersAdminController.prototype.findAll,
    );
    expect(access.action).toBe('volunteers');
  });
});

describe('volunteer controllers', () => {
  it('hand each request to the service', async () => {
    const service = {
      create: jest.fn().mockResolvedValue({ received: true }),
      findAll: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ status: 'contacted' }),
      remove: jest.fn().mockResolvedValue({ deleted: true }),
    } as unknown as VolunteersService;
    const dto = plainToInstance(CreateVolunteerDto, form);

    expect(await new VolunteersController(service).create(dto)).toEqual({
      received: true,
    });
    const admin = new VolunteersAdminController(service);
    const staff = {
      userId: 'u1',
      email: 'a@sdl.mk',
      role: 'staff',
      permissions: ['volunteers'],
      scope: { all: false, municipalities: ['kumanovo'] },
    };
    expect(await admin.findAll(staff)).toEqual([]);
    expect(await admin.update('a', { status: 'contacted' }, staff)).toEqual({
      status: 'contacted',
    });
    expect(await admin.remove('a', staff)).toEqual({ deleted: true });
    expect(service.create).toHaveBeenCalledWith(dto);
    expect(service.findAll).toHaveBeenCalledWith(staff.scope);
    expect(service.update).toHaveBeenCalledWith(
      'a',
      { status: 'contacted' },
      staff.scope,
    );
    expect(service.remove).toHaveBeenCalledWith('a', staff.scope);
  });
});
