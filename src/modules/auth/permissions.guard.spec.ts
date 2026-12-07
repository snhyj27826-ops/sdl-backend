import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';
import { Permission } from './roles.enum';

describe('PermissionsGuard', () => {
  const contextFor = (user: unknown, required?: Permission[]) => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(required);
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    };
    return new PermissionsGuard(reflector).canActivate(context as never);
  };

  it('lets anything through when no permission is required', () => {
    expect(contextFor(undefined)).toBe(true);
  });

  it('requires a staff account holding every listed permission', () => {
    const staff = { role: 'staff', permissions: ['members', 'videos'] };
    expect(contextFor(staff, [Permission.Videos])).toBe(true);
    expect(contextFor(staff, [Permission.Members, Permission.Videos])).toBe(
      true,
    );
    expect(
      contextFor({ role: 'staff', permissions: ['videos'] }, [
        Permission.Members,
      ]),
    ).toBe(false);
    expect(contextFor({ role: 'staff' }, [Permission.Videos])).toBe(false);
  });

  it('lets "all" through every area', () => {
    const owner = { role: 'staff', permissions: ['all'] };
    expect(contextFor(owner, [Permission.Members, Permission.Videos])).toBe(
      true,
    );
    expect(
      contextFor({ role: 'admin', permissions: ['all'] }, [Permission.Videos]),
    ).toBe(false);
  });

  it('refuses other roles even if they somehow hold the permission', () => {
    expect(
      contextFor({ role: 'admin', permissions: ['videos'] }, [
        Permission.Videos,
      ]),
    ).toBe(false);
    expect(contextFor(undefined, [Permission.Videos])).toBe(false);
  });
});
