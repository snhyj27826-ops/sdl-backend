import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DOCUMENT_CATEGORIES, DocumentCategory } from '../document.schema';

// Multipart form fields arrive as text.
const toBoolean = ({ value }: { value: unknown }) =>
  value === true || value === 'true'
    ? true
    : value === false || value === 'false'
      ? false
      : value;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Sent as multipart/form-data together with the PDF in `file`.
export class AdminDocumentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleMk: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleSr: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleEn: string;

  @IsIn(DOCUMENT_CATEGORIES)
  category: DocumentCategory;

  @IsDateString()
  lastUpdated: string;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateAdminDocumentDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleMk?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleSr?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  titleEn?: string;

  @IsOptional()
  @IsIn(DOCUMENT_CATEGORIES)
  category?: DocumentCategory;

  @IsOptional()
  @IsDateString()
  lastUpdated?: string;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  isPublished?: boolean;
}
