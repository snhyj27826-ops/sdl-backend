import { NotFoundException } from '@nestjs/common';
import { mockQuery } from '../../test-utils/mongoose-mock';
import { DocumentsController } from './documents/documents.controller';
import { DocumentsService } from './documents/documents.service';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { OrganizationController } from './organization/organization.controller';
import { OrganizationService } from './organization/organization.service';
import { OrganizationMemberSchema } from './organization/organization-member.schema';
import { TimelineController } from './timeline/timeline.controller';
import { TimelineService } from './timeline/timeline.service';

const localized = (value: string) => ({
  en: `${value}-en`,
  sr: `${value}-sr`,
  mk: `${value}-mk`,
});

const crudModel = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn().mockResolvedValue({ _id: 'new' }),
  findByIdAndUpdate: jest.fn().mockReturnValue(mockQuery({ _id: 'upd' })),
  findByIdAndDelete: jest.fn().mockReturnValue(mockQuery({ _id: 'del' })),
});

// Shared CRUD behaviour of the three content services.
function itSupportsCrud(
  build: (model: ReturnType<typeof crudModel>) => {
    findAll(): Promise<unknown>;
    create(dto: unknown): Promise<unknown>;
    update(id: string, dto: unknown): Promise<unknown>;
    remove(id: string): Promise<unknown>;
  },
) {
  it('supports findAll / create / update / remove', async () => {
    const model = crudModel();
    const service = build(model);
    model.find.mockReturnValue(mockQuery([{ _id: 'a' }]));

    await expect(service.findAll()).resolves.toEqual([{ _id: 'a' }]);
    await expect(service.create({ x: 1 })).resolves.toEqual({ _id: 'new' });
    expect(model.create).toHaveBeenCalledWith({ x: 1 });
    await expect(service.update('id1', { x: 2 })).resolves.toEqual({
      _id: 'upd',
    });
    expect(model.findByIdAndUpdate).toHaveBeenCalledWith(
      'id1',
      { x: 2 },
      { new: true, runValidators: true },
    );
    await expect(service.remove('id1')).resolves.toEqual({ _id: 'del' });
    expect(model.findByIdAndDelete).toHaveBeenCalledWith('id1');
  });
}

describe('DocumentsService', () => {
  itSupportsCrud((model) => new DocumentsService(model as never) as never);

  it('returns published documents with a localized title', async () => {
    const model = crudModel();
    const query = mockQuery([{ path: '/a.pdf', title: localized('Statute') }]);
    model.find.mockReturnValue(query);
    const service = new DocumentsService(model as never);

    await expect(service.findPublished({ locale: 'mk' })).resolves.toEqual([
      { path: '/a.pdf', title: 'Statute-mk' },
    ]);
    expect(model.find).toHaveBeenCalledWith({ isPublished: true });
    expect(query.sort).toHaveBeenCalledWith({ lastUpdated: -1 });
  });

  it('defaults to English', async () => {
    const model = crudModel();
    model.find.mockReturnValue(mockQuery([{ title: localized('T') }]));
    const service = new DocumentsService(model as never);

    await expect(service.findPublished({} as never)).resolves.toEqual([
      { title: 'T-en' },
    ]);
  });
});

describe('MediaService', () => {
  it('lists media newest first', async () => {
    const query = mockQuery(['m']);
    const model = { find: jest.fn().mockReturnValue(query) };

    await expect(new MediaService(model as never).findAll()).resolves.toEqual([
      'm',
    ]);
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1 });
  });
});

describe('OrganizationService', () => {
  itSupportsCrud((model) => new OrganizationService(model as never) as never);

  const member = {
    _id: 'm1',
    fullName: localized('Name'),
    profession: localized('Job'),
    biography: localized('Bio'),
  };
  const expected = {
    _id: 'm1',
    fullName: 'Name-sr',
    profession: 'Job-sr',
    biography: 'Bio-sr',
  };

  it('findPublished filters by category and localizes', async () => {
    const model = crudModel();
    const query = mockQuery([member]);
    model.find.mockReturnValue(query);
    const service = new OrganizationService(model as never);

    await expect(service.findPublished('sr', 'president')).resolves.toEqual([
      expected,
    ]);
    expect(model.find).toHaveBeenCalledWith({
      isPublished: true,
      category: 'president',
    });
    expect(query.sort).toHaveBeenCalledWith({ sortOrder: 1, 'fullName.sr': 1 });
  });

  it('findPublished without a category returns everyone published', async () => {
    const model = crudModel();
    model.find.mockReturnValue(mockQuery([]));
    await new OrganizationService(model as never).findPublished('en');
    expect(model.find).toHaveBeenCalledWith({ isPublished: true });
  });

  it('findPublishedMember looks up by id first', async () => {
    const model = crudModel();
    model.findOne.mockReturnValue(mockQuery(member));
    const service = new OrganizationService(model as never);

    await expect(
      service.findPublishedMember('sr', 'president', 'm1'),
    ).resolves.toEqual(expected);
    expect(model.findOne).toHaveBeenCalledWith({
      isPublished: true,
      _id: 'm1',
    });
  });

  it('findPublishedMember falls back to the category', async () => {
    const model = crudModel();
    model.findOne.mockReturnValue(mockQuery(member));
    await new OrganizationService(model as never).findPublishedMember(
      'sr',
      'president',
    );
    expect(model.findOne).toHaveBeenCalledWith({
      isPublished: true,
      category: 'president',
    });
  });

  it('findPublishedMember throws NotFound with a helpful message', async () => {
    const model = crudModel();
    model.findOne.mockReturnValue(mockQuery(null));
    const service = new OrganizationService(model as never);

    await expect(
      service.findPublishedMember('en', undefined, 'x'),
    ).rejects.toThrow('No member found for id "x"');
    await expect(
      service.findPublishedMember('en', 'president'),
    ).rejects.toThrow(
      new NotFoundException('No member found for category "president"'),
    );
  });

  it('schema requires at least one category', () => {
    const validator = (
      OrganizationMemberSchema.path('category') as any
    ).validators.find((v: { message: string }) =>
      v.message.includes('at least one'),
    ).validator;
    expect(validator(['president'])).toBe(true);
    expect(validator([])).toBe(false);
    expect(validator(undefined)).toBe(false);
  });
});

describe('TimelineService', () => {
  itSupportsCrud((model) => new TimelineService(model as never) as never);

  const event = {
    year: 2020,
    title: localized('T'),
    subtitle: localized('S'),
    description: localized('D'),
  };

  it('paginates, localizes and reports hasMore', async () => {
    const model = crudModel();
    const query = mockQuery([event, { ...event, subtitle: undefined }]);
    model.find.mockReturnValue(query);
    model.countDocuments.mockReturnValue(mockQuery(5));
    const service = new TimelineService(model as never);

    const result = await service.findPublished({
      page: 2,
      limit: 2,
      locale: 'mk',
    });

    expect(query.skip).toHaveBeenCalledWith(2);
    expect(query.limit).toHaveBeenCalledWith(2);
    expect(result).toEqual({
      data: [
        { year: 2020, title: 'T-mk', subtitle: 'S-mk', description: 'D-mk' },
        { year: 2020, title: 'T-mk', subtitle: undefined, description: 'D-mk' },
      ],
      total: 5,
      hasMore: true,
    });
  });

  it('uses defaults and reports the last page', async () => {
    const model = crudModel();
    const query = mockQuery([event]);
    model.find.mockReturnValue(query);
    model.countDocuments.mockReturnValue(mockQuery(1));

    const result = await new TimelineService(model as never).findPublished(
      {} as never,
    );

    expect(query.skip).toHaveBeenCalledWith(0);
    expect(query.limit).toHaveBeenCalledWith(3);
    expect(result.hasMore).toBe(false);
    expect(result.data[0].title).toBe('T-en');
  });
});

describe('public content controllers', () => {
  it('DocumentsController passes the body through', () => {
    const service = { findPublished: jest.fn().mockReturnValue('docs') };
    expect(
      new DocumentsController(service as never).findPublished({ locale: 'sr' }),
    ).toBe('docs');
    expect(service.findPublished).toHaveBeenCalledWith({ locale: 'sr' });
  });

  it('MediaController lists media', () => {
    const service = { findAll: jest.fn().mockReturnValue('media') };
    expect(new MediaController(service as never).findAll()).toBe('media');
  });

  it('TimelineController passes the body through', () => {
    const service = { findPublished: jest.fn().mockReturnValue('events') };
    const body = { page: 1, limit: 3, locale: 'en' as const };
    expect(new TimelineController(service as never).findPublished(body)).toBe(
      'events',
    );
    expect(service.findPublished).toHaveBeenCalledWith(body);
  });

  it('OrganizationController defaults the locale to English', () => {
    const service = {
      findPublished: jest.fn(),
      findPublishedMember: jest.fn(),
    };
    const controller = new OrganizationController(service as never);

    controller.findPublished({});
    controller.findPublished({ locale: 'mk', category: 'president' });
    controller.findMember({ id: 'abc' });
    controller.findMember({ locale: 'sr', category: 'president' });

    expect(service.findPublished).toHaveBeenNthCalledWith(1, 'en', undefined);
    expect(service.findPublished).toHaveBeenNthCalledWith(2, 'mk', 'president');
    expect(service.findPublishedMember).toHaveBeenNthCalledWith(
      1,
      'en',
      undefined,
      'abc',
    );
    expect(service.findPublishedMember).toHaveBeenNthCalledWith(
      2,
      'sr',
      'president',
      undefined,
    );
  });
});
