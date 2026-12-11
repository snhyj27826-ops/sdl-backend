import { ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SetMunicipalitiesDto } from '../staff/staff.dto';
import { AllMunicipalitiesGuard } from './all-municipalities.guard';
import { inScope, scopeFilter, scopeOf } from './municipality-scope';

describe('municipality scope', () => {
  it('gives owners and "all municipalities" accounts everyone', () => {
    expect(scopeOf({ permissions: ['all'] })).toEqual({
      all: true,
      municipalities: [],
    });
    expect(
      scopeOf({ permissions: ['members'], allMunicipalities: true }),
    ).toEqual({ all: true, municipalities: [] });
  });

  it('gives everybody else only what was assigned, and nobody by default', () => {
    expect(scopeOf({ permissions: ['members'] })).toEqual({
      all: false,
      municipalities: [],
    });
    const scope = scopeOf({
      permissions: ['members'],
      assignedMunicipalities: ['kumanovo'],
    });
    expect(scopeFilter(scope)).toEqual({
      municipalityCode: { $in: ['kumanovo'] },
    });
    expect(inScope(scope, 'kumanovo')).toBe(true);
    expect(inScope(scope, 'bitola')).toBe(false);
    expect(inScope(scope, undefined)).toBe(false);
    expect(scopeFilter({ all: true, municipalities: [] })).toEqual({});
  });

  it('AllMunicipalitiesGuard lets through only staff who see everyone', () => {
    const guard = new AllMunicipalitiesGuard();
    const request = (user: unknown) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
      }) as never;
    expect(
      guard.canActivate(request({ scope: { all: true, municipalities: [] } })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        request({ scope: { all: false, municipalities: ['kumanovo'] } }),
      ),
    ).toThrow(ForbiddenException);
    expect(() => guard.canActivate(request(undefined))).toThrow(
      ForbiddenException,
    );
  });

  it('accepts only known codes, sorted, and empties the list for "all"', () => {
    const dto = (body: object) => plainToInstance(SetMunicipalitiesDto, body);
    const sorted = dto({
      allMunicipalities: false,
      municipalities: ['stip', 'aerodrom', 'stip'],
    });
    expect(validateSync(sorted)).toEqual([]);
    expect(sorted.municipalities).toEqual(['aerodrom', 'stip']);
    const all = dto({ allMunicipalities: true, municipalities: ['stip'] });
    expect(all.municipalities).toEqual([]);
    expect(
      validateSync(dto({ allMunicipalities: false, municipalities: ['x'] })),
    ).not.toEqual([]);
    expect(validateSync(dto({ municipalities: [] }))).not.toEqual([]);
  });
});
