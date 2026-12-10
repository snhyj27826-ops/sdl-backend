import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DocumentsAdminController } from '../content/documents/documents-admin.controller';
import { OrganizationAdminController } from '../content/organization/organization-admin.controller';
import { TimelineAdminController } from '../content/timeline/timeline-admin.controller';
import { VideosAdminController } from '../content/videos/videos.controller';
import { MembershipController } from '../membership/membership.controller';
import { ProfileController } from '../membership/profile/profile.controller';
import { StaffController } from '../staff/staff.controller';
import { BranchesAdminController } from '../content/branches/branches.controller';
import { VolunteersAdminController } from '../volunteers/volunteers.controller';
import { AUDIT_KEY, AuditOptions } from './audited.decorator';
import { StepUpGuard } from '../auth/step-up.guard';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';

const CONTROLLERS = [
  MembershipController,
  ProfileController,
  VideosAdminController,
  DocumentsAdminController,
  OrganizationAdminController,
  TimelineAdminController,
  BranchesAdminController,
  VolunteersAdminController,
  StaffController,
];

const READS = [RequestMethod.GET, RequestMethod.HEAD, RequestMethod.OPTIONS];

// Every handler of a controller that changes data.
function changingHandlers(controller: new (...args: never[]) => unknown) {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor')
    .map((name) => ({ name, handler: proto[name] as object }))
    .filter(({ handler }) => {
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      return method !== undefined && !READS.includes(method);
    });
}

function options(
  controller: new (...args: never[]) => unknown,
  name: string,
): AuditOptions {
  return Reflect.getMetadata(
    AUDIT_KEY,
    (controller.prototype as Record<string, object>)[name],
  );
}

describe('audited endpoints', () => {
  it.each(CONTROLLERS.map((c) => [c.name, c] as const))(
    '%s logs every endpoint that changes data',
    (_, controller) => {
      const handlers = changingHandlers(controller);
      expect(handlers.length).toBeGreaterThan(0);
      const missing = handlers
        .filter(({ handler }) => !Reflect.getMetadata(AUDIT_KEY, handler))
        .map(({ name, handler }) => {
          const path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
          return `${name} (${String(path)})`;
        });
      expect(missing).toEqual([]);
    },
  );

  it('never keeps values for members or staff accounts', () => {
    for (const controller of [
      MembershipController,
      ProfileController,
      StaffController,
      VolunteersAdminController,
    ]) {
      for (const { name } of changingHandlers(controller)) {
        expect(options(controller, name).values).toBeFalsy();
      }
    }
  });

  it('names staff accounts by email and records their permissions', async () => {
    const meta = (
      name: string,
      before: Record<string, unknown> | null,
      after: Record<string, unknown> | null,
    ) =>
      options(StaffController, name).meta?.({
        params: {},
        result: undefined,
        before,
        after,
        load: async () => null,
      });
    for (const name of ['create', 'setPermissions', 'disable', 'enable']) {
      expect(
        options(StaffController, name).label?.({ email: 'ana@sdl.mk' }),
      ).toBe('ana@sdl.mk');
    }
    expect(
      await meta('create', null, { permissions: ['videos', 'members'] }),
    ).toEqual({ permissions: 'videos, members' });
    expect(
      await meta(
        'setPermissions',
        { permissions: ['all'] },
        { permissions: ['videos'] },
      ),
    ).toEqual({ from: 'all', to: 'videos' });
    expect(await meta('setPermissions', null, null)).toEqual({
      from: undefined,
      to: undefined,
    });
  });

  it('asks for a fresh 2FA code before every staff account change', () => {
    for (const { handler } of changingHandlers(StaffController)) {
      const guards: unknown[] =
        Reflect.getMetadata('__guards__', handler) ?? [];
      expect(guards).toContain(StepUpGuard);
    }
    expect(Reflect.getMetadata(PERMISSIONS_KEY, StaffController)).toEqual([
      'all',
    ]);
  });

  it('names website content by its Macedonian title', () => {
    const title = { title: 'Колегиум' };
    const localized = {
      title: { mk: 'Статут', en: 'Statute' },
      fullName: { mk: 'Саша', en: 'Sasha' },
    };
    for (const name of ['create', 'update', 'remove']) {
      const video = options(VideosAdminController, name);
      const document = options(DocumentsAdminController, name);
      const official = options(OrganizationAdminController, name);
      const history = options(TimelineAdminController, name);
      expect(video.label?.(title)).toBe('Колегиум');
      expect(document.label?.(localized)).toBe('Статут');
      expect(official.label?.(localized)).toBe('Саша');
      expect(history.label?.(localized)).toBe('Статут');
      expect(history.label?.({})).toBeUndefined();
      expect(document.label?.({})).toBeUndefined();
      expect(official.label?.({})).toBeUndefined();
    }
  });

  it('describes member actions by member number', async () => {
    const meta = (name: string, context: object) =>
      options(MembershipController, name).meta?.({
        params: {},
        result: undefined,
        before: null,
        after: null,
        load: async () => null,
        ...context,
      });

    expect(
      options(MembershipController, 'updateMember').label?.({
        memberNumber: 'SDL-000001',
      }),
    ).toBe('SDL-000001');
    expect(
      await meta('runSync', { result: { imported: 3, failed: 1 } }),
    ).toEqual({ imported: 3, failed: 1 });
    expect(await meta('runSync', {})).toEqual({
      imported: undefined,
      failed: undefined,
    });
    expect(
      await meta('merge', { result: { memberNumber: 'SDL-000045' } }),
    ).toEqual({ into: 'SDL-000045' });
    expect(await meta('merge', {})).toEqual({ into: undefined });
    expect(
      await meta('confirmScan', { result: { memberNumber: 'SDL-000046' } }),
    ).toEqual({ member: 'SDL-000046' });
    expect(await meta('confirmScan', {})).toEqual({ member: undefined });
    expect(
      await meta('dismissDuplicate', {
        params: { otherId: 'o1' },
        load: async (_model: string, id: string) =>
          id === 'o1' ? { memberNumber: 'SDL-000047' } : null,
      }),
    ).toEqual({ other: 'SDL-000047' });
    expect(await meta('dismissDuplicate', { params: {} })).toEqual({
      other: undefined,
    });
  });
});
