import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AdminDocumentDto } from './documents/dto/admin-document.dto';
import { ListVideosQueryDto } from './videos/dto/video.dto';
import { ListAuditQueryDto } from '../audit/dto/list-audit-query.dto';
import { CreateStaffDto, SetPermissionsDto } from '../staff/staff.dto';

// The same options the controllers use.
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
const run = <T>(metatype: new () => T, value: object, type = 'body') =>
  pipe.transform(value, { metatype, type: type as 'body' }) as Promise<T>;

describe('AdminDocumentDto', () => {
  const fields = {
    titleMk: '  Статут  ',
    titleSr: 'Статут',
    titleEn: 'Statute',
    category: 'statute',
    lastUpdated: '2026-11-01',
    isPublished: 'false',
  };

  it('trims titles and reads multipart booleans', async () => {
    const dto = await run(AdminDocumentDto, fields);
    expect(dto.titleMk).toBe('Статут');
    expect(dto.isPublished).toBe(false);
  });

  it('rejects a blank title and a non-boolean flag', async () => {
    await expect(
      run(AdminDocumentDto, { ...fields, titleEn: '   ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      run(AdminDocumentDto, { ...fields, isPublished: 'yes' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects fields the client may not set', async () => {
    await expect(
      run(AdminDocumentDto, { ...fields, path: '/etc/passwd' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ListVideosQueryDto', () => {
  it('reads paging from the query string, with defaults', async () => {
    const dto = await run(ListVideosQueryDto, { page: '2' }, 'query');
    expect(dto).toMatchObject({ page: 2, limit: 12 });
  });

  it('caps the page size', async () => {
    await expect(
      run(ListVideosQueryDto, { limit: '500' }, 'query'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ListAuditQueryDto', () => {
  it('reads filters and paging from the query string', async () => {
    const dto = await run(
      ListAuditQueryDto,
      { area: 'videos', actor: 'ana@sdl.mk', page: '2' },
      'query',
    );
    expect(dto).toMatchObject({
      area: 'videos',
      actor: 'ana@sdl.mk',
      page: 2,
      pageSize: 50,
    });
  });

  it('rejects an unknown area and oversized pages', async () => {
    await expect(
      run(ListAuditQueryDto, { area: 'passwords' }, 'query'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      run(ListAuditQueryDto, { pageSize: '1000' }, 'query'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('staff account DTOs', () => {
  it('keeps areas in a fixed order, and `all` on its own', async () => {
    expect(
      (
        await run(SetPermissionsDto, {
          permissions: ['documents', 'members', 'documents'],
        })
      ).permissions,
    ).toEqual(['members', 'documents']);
    expect(
      (await run(SetPermissionsDto, { permissions: ['videos', 'all'] }))
        .permissions,
    ).toEqual(['all']);
  });

  it('rejects unknown or no permissions, and fields like role', async () => {
    for (const permissions of [[], ['god'], ['videos', 'god'], 'all']) {
      await expect(
        run(SetPermissionsDto, { permissions }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      run(CreateStaffDto, {
        email: 'a@sdl.mk',
        permissions: ['videos'],
        role: 'staff',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      run(CreateStaffDto, { email: 'not-email', permissions: ['videos'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('normalizes the email', async () => {
    const dto = await run(CreateStaffDto, {
      email: '  Ana@SDL.mk ',
      firstName: ' Ана ',
      permissions: ['videos'],
    });
    expect(dto).toMatchObject({ email: 'ana@sdl.mk', firstName: 'Ана' });
  });
});
