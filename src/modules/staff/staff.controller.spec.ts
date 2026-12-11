import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { StaffController } from './staff.controller';
import { InviteController } from './invite.controller';

describe('StaffController', () => {
  const admin = {
    userId: 'owner',
    email: 'owner@sdl.mk',
    role: 'staff',
    permissions: ['all'],
    scope: { all: true, municipalities: [] },
  };
  const staff = {
    list: jest.fn().mockResolvedValue('list'),
    create: jest.fn().mockResolvedValue('created'),
    setPermissions: jest.fn().mockResolvedValue('permissions'),
    sendInvite: jest.fn().mockResolvedValue('invited'),
    resetTwoFactor: jest.fn().mockResolvedValue('two-factor'),
    disable: jest.fn().mockResolvedValue('disabled'),
    enable: jest.fn().mockResolvedValue('enabled'),
  };
  const controller = new StaffController(staff as never);

  it('is for owners only', () => {
    expect(new Reflector().get(PERMISSIONS_KEY, StaffController)).toEqual([
      'all',
    ]);
  });

  it('passes the signed-in owner to every call', async () => {
    const dto = { email: 'ana@sdl.mk', permissions: ['videos'] };
    expect(await controller.list(admin)).toBe('list');
    expect(staff.list).toHaveBeenCalledWith('owner');
    expect(await controller.create(admin, dto)).toBe('created');
    expect(staff.create).toHaveBeenCalledWith('owner', dto);
    expect(
      await controller.setPermissions(admin, 'a1', { permissions: ['all'] }),
    ).toBe('permissions');
    expect(staff.setPermissions).toHaveBeenCalledWith('owner', 'a1', ['all']);
    expect(await controller.sendInvite(admin, 'a1')).toBe('invited');
    expect(await controller.resetTwoFactor(admin, 'a1')).toBe('two-factor');
    expect(await controller.disable(admin, 'a1')).toBe('disabled');
    expect(await controller.enable(admin, 'a1')).toBe('enabled');
    for (const method of [
      'sendInvite',
      'resetTwoFactor',
      'disable',
      'enable',
    ]) {
      expect(staff[method as keyof typeof staff]).toHaveBeenCalledWith(
        'owner',
        'a1',
      );
    }
  });
});

describe('InviteController', () => {
  it('passes the token, password and address on', async () => {
    const invites = {
      check: jest.fn().mockResolvedValue({ email: 'a@sdl.mk' }),
      accept: jest.fn().mockResolvedValue({ email: 'a@sdl.mk' }),
    };
    const controller = new InviteController(invites as never);
    expect(await controller.check({ token: 't' })).toEqual({
      email: 'a@sdl.mk',
    });
    expect(invites.check).toHaveBeenCalledWith('t');
    await controller.accept({ token: 't', password: 'p' }, '1.2.3.4');
    expect(invites.accept).toHaveBeenCalledWith('t', 'p', '1.2.3.4');
  });
});
