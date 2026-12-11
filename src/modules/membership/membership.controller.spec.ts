import { NotFoundException, StreamableFile } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { AllMunicipalitiesGuard } from '../auth/all-municipalities.guard';
import { Permission } from '../auth/roles.enum';
import { MembershipController } from './membership.controller';

describe('MembershipController', () => {
  const admin = {
    userId: 'u1',
    email: 'admin@sdl.mk',
    role: 'staff',
    permissions: ['members'],
    scope: { all: true, municipalities: [] },
  };
  const members = {
    list: jest.fn().mockResolvedValue('list'),
    stats: jest.fn().mockResolvedValue('stats'),
    monthlyJoins: jest.fn().mockResolvedValue('monthly'),
    listDuplicates: jest.fn().mockResolvedValue('dups'),
    createManual: jest
      .fn()
      .mockResolvedValue({ _id: { toString: () => 'm1' } }),
    findById: jest.fn().mockResolvedValue('member'),
    update: jest.fn().mockResolvedValue('updated'),
    merge: jest.fn().mockResolvedValue('merged'),
    dismissDuplicate: jest.fn().mockResolvedValue('dismissed'),
    anyInScope: jest.fn(),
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
  const controller = new MembershipController(
    members as never,
    documents as never,
    scans as never,
    sync as never,
  );

  it('is limited to staff with the members permission', () => {
    expect(new Reflector().get(PERMISSIONS_KEY, MembershipController)).toEqual([
      Permission.Members,
    ]);
  });

  it("delegates member endpoints with the admin's scope", async () => {
    const fields = {
      firstName: 'А',
      lastName: 'Б',
      municipalityCode: 'kumanovo',
    };
    const scope = admin.scope;
    expect(await controller.listMembers({ search: 'x' }, admin)).toBe('list');
    expect(members.list).toHaveBeenCalledWith({ search: 'x' }, scope);
    expect(await controller.stats(admin)).toBe('stats');
    expect(members.stats).toHaveBeenCalledWith(scope);
    expect(await controller.monthlyJoins(admin)).toBe('monthly');
    expect(members.monthlyJoins).toHaveBeenCalledWith(scope);
    expect(await controller.duplicates()).toBe('dups');
    expect(await controller.createMember(fields, admin)).toBe('member');
    expect(members.createManual).toHaveBeenCalledWith(
      fields,
      'admin@sdl.mk',
      scope,
    );
    expect(members.findById).toHaveBeenCalledWith('m1', scope);
    expect(await controller.getMember('m1', admin)).toBe('member');
    expect(await controller.updateMember('m1', { notes: 'x' }, admin)).toBe(
      'updated',
    );
    expect(members.update).toHaveBeenCalledWith('m1', { notes: 'x' }, scope);
    expect(await controller.memberDocuments('m1', admin)).toBe('docs');
    expect(documents.listForMember).toHaveBeenCalledWith('m1', scope);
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
        { firstName: 'А', lastName: 'Б', municipalityCode: 'kumanovo' },
        admin,
      ),
    ).toBe('confirmed');
    expect(await controller.deleteScan('s1')).toBe('removed');
  });

  it('keeps screens across municipalities for staff who see them all', () => {
    const guarded = Object.getOwnPropertyNames(MembershipController.prototype)
      .filter((name) =>
        (
          Reflect.getMetadata(
            GUARDS_METADATA,
            MembershipController.prototype[name as keyof MembershipController],
          ) ?? []
        ).includes(AllMunicipalitiesGuard),
      )
      .sort();
    expect(guarded).toEqual([
      'confirmScan',
      'deleteScan',
      'dismissDuplicate',
      'duplicates',
      'getScan',
      'listScans',
      'merge',
      'runSync',
      'upload',
    ]);
  });

  it('opens a scan file to local staff only for their own members', async () => {
    const local = {
      ...admin,
      scope: { all: false, municipalities: ['kumanovo'] },
    };
    const id = '64b000000000000000000001';
    members.anyInScope.mockResolvedValueOnce(false);
    await expect(controller.scanFile(id, local)).rejects.toThrow(
      NotFoundException,
    );
    expect(members.anyInScope).toHaveBeenCalledWith(
      { 'sources.scannedFormId': expect.anything() },
      local.scope,
    );
    await expect(controller.scanFile('not-an-id', local)).rejects.toThrow(
      NotFoundException,
    );
    members.anyInScope.mockResolvedValueOnce(true);
    const file = await controller.scanFile(id, local);
    file.getStream().destroy();
  });

  it('only passes known scan statuses on', async () => {
    await controller.listScans('pending');
    await controller.listScans('anything');
    expect(scans.list.mock.calls).toEqual([['pending'], [undefined]]);
  });

  it('streams PDFs', async () => {
    const scan = await controller.scanFile('s1', admin);
    expect(scan).toBeInstanceOf(StreamableFile);
    expect(scan.getHeaders()).toMatchObject({
      type: 'application/pdf',
      disposition: 'inline; filename="scan-s1.pdf"',
    });
    scan.getStream().destroy();

    const application = await controller.applicationFile('a1', 0, admin);
    expect(documents.applicationFilePath).toHaveBeenCalledWith(
      'a1',
      0,
      admin.scope,
    );
    expect(application.getHeaders().disposition).toBe(
      'inline; filename="membership.controller.spec.ts"',
    );
    application.getStream().destroy();
  });
});
