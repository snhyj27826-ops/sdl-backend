import { StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { MembershipController } from './membership.controller';

describe('MembershipController', () => {
  const admin = {
    userId: 'u1',
    email: 'admin@sdl.mk',
    role: 'membership_admin',
  };
  const members = {
    list: jest.fn().mockResolvedValue('list'),
    stats: jest.fn().mockResolvedValue('stats'),
    listDuplicates: jest.fn().mockResolvedValue('dups'),
    createManual: jest
      .fn()
      .mockResolvedValue({ _id: { toString: () => 'm1' } }),
    findById: jest.fn().mockResolvedValue('member'),
    update: jest.fn().mockResolvedValue('updated'),
    merge: jest.fn().mockResolvedValue('merged'),
    dismissDuplicate: jest.fn().mockResolvedValue('dismissed'),
  };
  const documents = {
    listForMember: jest.fn().mockResolvedValue('docs'),
    applicationFilePath: jest.fn().mockResolvedValue(__filename),
  };
  const scans = {
    upload: jest.fn().mockResolvedValue('uploaded'),
    list: jest.fn().mockResolvedValue('scans'),
    findById: jest.fn().mockResolvedValue('scan'),
    filePath: jest.fn().mockResolvedValue(__filename),
    confirm: jest.fn().mockResolvedValue('confirmed'),
    remove: jest.fn().mockResolvedValue('removed'),
  };
  const sync = {
    status: jest.fn().mockReturnValue('status'),
    sync: jest.fn().mockResolvedValue('synced'),
  };
  const profile = {
    get: jest.fn().mockResolvedValue('profile'),
    update: jest.fn().mockResolvedValue('updated-profile'),
    changePassword: jest.fn().mockResolvedValue(undefined),
    municipalitySuggestions: jest.fn().mockResolvedValue(['Центар']),
  };
  const controller = new MembershipController(
    members as never,
    documents as never,
    scans as never,
    sync as never,
    profile as never,
  );

  it('is limited to membership admins', () => {
    expect(new Reflector().get(ROLES_KEY, MembershipController)).toEqual([
      Role.MembershipAdmin,
    ]);
  });

  it('delegates the profile endpoints for the signed-in admin', async () => {
    expect(await controller.me(admin)).toBe('profile');
    expect(profile.get).toHaveBeenCalledWith('u1');
    expect(await controller.updateMe(admin, { firstName: 'А' })).toBe(
      'updated-profile',
    );
    expect(profile.update).toHaveBeenCalledWith('u1', { firstName: 'А' });
    const passwords = { currentPassword: 'a', newPassword: 'b' };
    await controller.changePassword(admin, passwords);
    expect(profile.changePassword).toHaveBeenCalledWith('u1', passwords);
    expect(await controller.municipalities()).toEqual(['Центар']);
  });

  it('delegates member endpoints', async () => {
    const fields = { firstName: 'А', lastName: 'Б' };
    expect(await controller.listMembers({ search: 'x' })).toBe('list');
    expect(await controller.stats()).toBe('stats');
    expect(await controller.duplicates()).toBe('dups');
    expect(await controller.createMember(fields, admin)).toBe('member');
    expect(members.createManual).toHaveBeenCalledWith(fields, 'admin@sdl.mk');
    expect(members.findById).toHaveBeenCalledWith('m1');
    expect(await controller.getMember('m1')).toBe('member');
    expect(await controller.updateMember('m1', { notes: 'x' })).toBe('updated');
    expect(await controller.memberDocuments('m1')).toBe('docs');
    expect(await controller.merge('m1', { intoId: 'm2' })).toBe('merged');
    expect(members.merge).toHaveBeenCalledWith('m1', 'm2');
    expect(await controller.dismissDuplicate('m1', 'm2')).toBe('dismissed');
  });

  it('delegates sync endpoints', async () => {
    expect(controller.syncStatus()).toBe('status');
    expect(await controller.runSync()).toBe('synced');
  });

  it('delegates scan endpoints', async () => {
    const file = { buffer: Buffer.from(''), originalname: 'a.pdf', size: 0 };
    expect(await controller.upload(file, admin)).toBe('uploaded');
    expect(scans.upload).toHaveBeenCalledWith(file, 'admin@sdl.mk');
    expect(await controller.getScan('s1')).toBe('scan');
    expect(
      await controller.confirmScan(
        's1',
        { firstName: 'А', lastName: 'Б' },
        admin,
      ),
    ).toBe('confirmed');
    expect(await controller.deleteScan('s1')).toBe('removed');
  });

  it('only passes known scan statuses on', async () => {
    await controller.listScans('pending');
    await controller.listScans('anything');
    expect(scans.list.mock.calls).toEqual([['pending'], [undefined]]);
  });

  it('streams PDFs', async () => {
    const scan = await controller.scanFile('s1');
    expect(scan).toBeInstanceOf(StreamableFile);
    expect(scan.getHeaders()).toMatchObject({
      type: 'application/pdf',
      disposition: 'inline; filename="scan-s1.pdf"',
    });
    scan.getStream().destroy();

    const application = await controller.applicationFile('a1', 0);
    expect(documents.applicationFilePath).toHaveBeenCalledWith('a1', 0);
    expect(application.getHeaders().disposition).toBe(
      'inline; filename="membership.controller.spec.ts"',
    );
    application.getStream().destroy();
  });
});
