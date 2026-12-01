import { ContentAdminController } from './content-admin.controller';
import { ContentAdminService } from './content-admin.service';

const crud = (prefix: string) => ({
  findAll: jest.fn().mockReturnValue(`${prefix}:all`),
  create: jest.fn().mockReturnValue(`${prefix}:create`),
  update: jest.fn().mockReturnValue(`${prefix}:update`),
  remove: jest.fn().mockReturnValue(`${prefix}:remove`),
});

describe('ContentAdmin', () => {
  const timeline = crud('timeline');
  const organization = crud('organization');
  const documents = crud('documents');
  const service = new ContentAdminService(
    timeline as never,
    organization as never,
    documents as never,
  );
  const controller = new ContentAdminController(service);
  const payload = { any: 'payload' } as never;

  it.each([
    ['getTimeline', [], timeline.findAll, 'timeline:all'],
    ['createTimeline', [payload], timeline.create, 'timeline:create'],
    ['updateTimeline', ['id', payload], timeline.update, 'timeline:update'],
    ['deleteTimeline', ['id'], timeline.remove, 'timeline:remove'],
    ['getOrganization', [], organization.findAll, 'organization:all'],
    [
      'createOrganizationMember',
      [payload],
      organization.create,
      'organization:create',
    ],
    [
      'updateOrganizationMember',
      ['id', payload],
      organization.update,
      'organization:update',
    ],
    [
      'deleteOrganizationMember',
      ['id'],
      organization.remove,
      'organization:remove',
    ],
    ['getDocuments', [], documents.findAll, 'documents:all'],
    ['createDocument', [payload], documents.create, 'documents:create'],
    ['updateDocument', ['id', payload], documents.update, 'documents:update'],
    ['deleteDocument', ['id'], documents.remove, 'documents:remove'],
  ] as const)(
    '%s routes through to the content service',
    (method, args, target, expected) => {
      expect((controller as any)[method](...args)).toBe(expected);
      expect(target).toHaveBeenCalledWith(...args);
    },
  );
});
