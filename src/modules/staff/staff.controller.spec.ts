import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { StaffController } from './staff.controller';

describe('StaffController', () => {
  const admin = {
    userId: 'owner',
    email: 'owner@sdl.mk',
    role: 'staff',
    permissions: ['all'],
  };
  const staff = {
    list: jest.fn().mockResolvedValue('list'),
    create: jest.fn().mockResolvedValue('created'),
    setPermissions: jest.fn().mockResolvedValue('permissions'),
    resetPassword: jest.fn().mockResolvedValue('password'),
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
    expect(await controller.resetPassword(admin, 'a1')).toBe('password');
    expect(await controller.resetTwoFactor(admin, 'a1')).toBe('two-factor');
    expect(await controller.disable(admin, 'a1')).toBe('disabled');
    expect(await controller.enable(admin, 'a1')).toBe('enabled');
    for (const method of [
      'resetPassword',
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
