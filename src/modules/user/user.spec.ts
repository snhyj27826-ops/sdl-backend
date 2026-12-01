import * as bcrypt from 'bcrypt';
import { UserController } from './user.controller';
import { UserService } from './user.service';

describe('UserService', () => {
  const saved: unknown[] = [];
  const exec = jest.fn();
  const UserModel = jest.fn().mockImplementation((data) => ({
    ...data,
    save: jest.fn().mockImplementation(() => {
      saved.push(data);
      return Promise.resolve(data);
    }),
  }));
  Object.assign(UserModel, {
    findOne: jest.fn().mockReturnValue({ exec }),
    find: jest.fn().mockReturnValue({ exec }),
  });
  const service = new UserService(UserModel as never);

  it('findOne looks the user up by email', async () => {
    exec.mockResolvedValue({ email: 'a@b.c' });
    await expect(service.findOne('a@b.c')).resolves.toEqual({ email: 'a@b.c' });
    expect((UserModel as any).findOne).toHaveBeenCalledWith({ email: 'a@b.c' });
  });

  it('findAll returns every user', async () => {
    exec.mockResolvedValue([1, 2]);
    await expect(service.findAll()).resolves.toEqual([1, 2]);
  });

  it('create hashes the password before saving', async () => {
    const user: any = await service.create({
      email: 'a@b.c',
      password: 'secret',
      firstName: 'Ana',
    });

    expect(user.email).toBe('a@b.c');
    expect(user.firstName).toBe('Ana');
    expect(user.password).not.toBe('secret');
    await expect(bcrypt.compare('secret', user.password)).resolves.toBe(true);
  });
});

describe('UserController', () => {
  const userService = { findAll: jest.fn().mockResolvedValue(['u']) };
  const controller = new UserController(userService as never);

  it('findAll delegates to the service', async () => {
    await expect(controller.findAll()).resolves.toEqual(['u']);
  });

  it('profile returns the injected user', () => {
    expect(controller.profile({ id: 1 })).toEqual({ id: 1 });
  });
});
