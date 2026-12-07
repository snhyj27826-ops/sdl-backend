import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ORGANIZATION_CATEGORIES,
  OrganizationCategory,
} from '../organization-category';

// Multipart form fields arrive as text; a repeated field arrives as a list.
const toBoolean = ({ value }: { value: unknown }) =>
  value === true || value === 'true'
    ? true
    : value === false || value === 'false'
      ? false
      : value;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const toList = ({ value }: { value: unknown }) =>
  value === undefined ? value : Array.isArray(value) ? value : [value];

const NAME = 120;
const PROFESSION = 200;
const BIOGRAPHY = 10_000;

function Text(max: number) {
  return function (target: object, key: string) {
    Transform(trim)(target, key);
    IsString()(target, key);
    IsNotEmpty()(target, key);
    MaxLength(max)(target, key);
  };
}

// Sent as multipart/form-data, with the photo (optional) in `photo`.
export class AdminOrganizationMemberDto {
  @Text(NAME) fullNameMk: string;
  @Text(NAME) fullNameSr: string;
  @Text(NAME) fullNameEn: string;

  @Text(PROFESSION) professionMk: string;
  @Text(PROFESSION) professionSr: string;
  @Text(PROFESSION) professionEn: string;

  @Text(BIOGRAPHY) biographyMk: string;
  @Text(BIOGRAPHY) biographySr: string;
  @Text(BIOGRAPHY) biographyEn: string;

  @Transform(toList)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(ORGANIZATION_CATEGORIES, { each: true })
  category: OrganizationCategory[];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder: number;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateAdminOrganizationMemberDto {
  @IsOptional() @Text(NAME) fullNameMk?: string;
  @IsOptional() @Text(NAME) fullNameSr?: string;
  @IsOptional() @Text(NAME) fullNameEn?: string;

  @IsOptional() @Text(PROFESSION) professionMk?: string;
  @IsOptional() @Text(PROFESSION) professionSr?: string;
  @IsOptional() @Text(PROFESSION) professionEn?: string;

  @IsOptional() @Text(BIOGRAPHY) biographyMk?: string;
  @IsOptional() @Text(BIOGRAPHY) biographySr?: string;
  @IsOptional() @Text(BIOGRAPHY) biographyEn?: string;

  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(ORGANIZATION_CATEGORIES, { each: true })
  category?: OrganizationCategory[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder?: number;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;

  // Removes the current photo; the website then shows its placeholder.
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  removePhoto?: boolean;
}
