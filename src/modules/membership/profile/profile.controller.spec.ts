import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../../common/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../../../common/decorators/permissions.decorator';
import { Role } from '../../auth/roles.enum';
import { ProfileController } from './profile.controller';

describe('ProfileController', () => {
  const admin = {
    userId: 'u1',
    email: 'admin@sdl.mk',
    role: 'staff',
    permissions: ['videos'],
  };
  const profile = {
    get: jest.fn().mockResolvedValue('profile'),
    update: jest.fn().mockResolvedValue('updated-profile'),
    changePassword: jest.fn().mockResolvedValue(undefined),
    municipalitySuggestions: jest.fn().mockResolvedValue(['Центар']),
  };
  const controller = new ProfileController(profile as never);

  it('is open to all staff, whatever their permissions', () => {
    const reflector = new Reflector();
    expect(reflector.get(ROLES_KEY, ProfileController)).toEqual([Role.Staff]);
    expect(reflector.get(PERMISSIONS_KEY, ProfileController)).toBeUndefined();
  });

  it('delegates to the profile service for the signed-in admin', async () => {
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
});
