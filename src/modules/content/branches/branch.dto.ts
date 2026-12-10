import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { LOCALES, Locale } from '../../../common/localization/localization';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const NAME = 120;
const ADDRESS = 200;
const CONTACT = 120;

function Required(max: number) {
  return function (target: object, key: string) {
    Transform(trim)(target, key);
    IsString()(target, key);
    IsNotEmpty()(target, key);
    MaxLength(max)(target, key);
  };
}

// Empty is allowed: the text is then not shown.
function Optional(max: number) {
  return function (target: object, key: string) {
    IsOptional()(target, key);
    Transform(trim)(target, key);
    IsString()(target, key);
    MaxLength(max)(target, key);
  };
}

const PHONE = /^\+?[0-9][0-9 ()/-]{5,38}$/;

// sdl-admin (JSON). A text in one language needs the other two as well;
// the service checks that.
export class AdminBranchDto {
  @Required(NAME) nameMk: string;
  @Required(NAME) nameSr: string;
  @Required(NAME) nameEn: string;

  @Optional(ADDRESS) addressMk?: string;
  @Optional(ADDRESS) addressSr?: string;
  @Optional(ADDRESS) addressEn?: string;

  @Optional(CONTACT) contactNameMk?: string;
  @Optional(CONTACT) contactNameSr?: string;
  @Optional(CONTACT) contactNameEn?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== '')
  @Matches(PHONE)
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_, value) => value !== '')
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder: number;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class FindBranchesDto {
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
