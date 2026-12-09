import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// The longest text field in sdl-admin (biography, history description).
export const MAX_TEXT = 10_000;

export class TranslateFieldDto {
  // The form field's name without the language suffix, e.g. `biography`.
  @IsString()
  @Matches(/^[a-zA-Z]{1,40}$/)
  key: string;

  // The Macedonian text.
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TEXT)
  text: string;

  // A person's name: transliterated, never translated.
  @IsOptional()
  @IsBoolean()
  name?: boolean;

  // The field's length limit, which the translations must also keep to.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_TEXT)
  max?: number;
}

export class TranslateDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ArrayUnique((field: TranslateFieldDto) => field?.key)
  @ValidateNested({ each: true })
  @Type(() => TranslateFieldDto)
  fields: TranslateFieldDto[];
}
