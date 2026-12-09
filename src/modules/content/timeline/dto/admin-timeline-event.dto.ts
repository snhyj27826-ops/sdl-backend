import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

// Multipart form fields arrive as text.
const toBoolean = ({ value }: { value: unknown }) =>
  value === true || value === 'true'
    ? true
    : value === false || value === 'false'
      ? false
      : value;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const TITLE = 120;
const DESCRIPTION = 10_000;
// History reaches back to the Middle Ages (the Battle of Maritsa, 1371).
const MIN_YEAR = 100;
const MAX_YEAR = 2100;

function Text(max: number) {
  return function (target: object, key: string) {
    Transform(trim)(target, key);
    IsString()(target, key);
    IsNotEmpty()(target, key);
    MaxLength(max)(target, key);
  };
}

function Year() {
  return function (target: object, key: string) {
    Type(() => Number)(target, key);
    IsInt()(target, key);
    Min(MIN_YEAR)(target, key);
    Max(MAX_YEAR)(target, key);
  };
}

function Order() {
  return function (target: object, key: string) {
    Type(() => Number)(target, key);
    IsInt()(target, key);
    Min(0)(target, key);
    Max(100_000)(target, key);
  };
}

// Sent as multipart/form-data, with the image (optional) in `image`.
export class AdminTimelineEventDto {
  @Year() year: number;

  @Text(TITLE) titleMk: string;
  @Text(TITLE) titleSr: string;
  @Text(TITLE) titleEn: string;

  @Text(DESCRIPTION) descriptionMk: string;
  @Text(DESCRIPTION) descriptionSr: string;
  @Text(DESCRIPTION) descriptionEn: string;

  // Orders entries of the same year.
  @Order() sortOrder: number;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateAdminTimelineEventDto {
  @IsOptional() @Year() year?: number;

  @IsOptional() @Text(TITLE) titleMk?: string;
  @IsOptional() @Text(TITLE) titleSr?: string;
  @IsOptional() @Text(TITLE) titleEn?: string;

  @IsOptional() @Text(DESCRIPTION) descriptionMk?: string;
  @IsOptional() @Text(DESCRIPTION) descriptionSr?: string;
  @IsOptional() @Text(DESCRIPTION) descriptionEn?: string;

  @IsOptional() @Order() sortOrder?: number;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;

  // Removes the current image; the entry is then shown without one.
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  removeImage?: boolean;
}
