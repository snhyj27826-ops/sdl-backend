import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

// What an admin can change about themselves. Email and role stay with the
// server administrator (see the create-membership-admin script).
export class UpdateProfileDto {
  @Trim()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName?: string;

  // Empty string clears the field.
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phoneNumber?: string;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  partyRole?: string;

  // Trimmed, blanks and repeats dropped.
  @Transform(({ value }) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.map((item) =>
              typeof item === 'string' ? item.trim() : item,
            ),
          ),
        ].filter((item) => item !== '')
      : value,
  )
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  municipalities?: string[];
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  currentPassword: string;

  @IsString()
  @MinLength(10)
  @MaxLength(200)
  newPassword: string;
}
