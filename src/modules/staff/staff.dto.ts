import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ALL_PERMISSIONS, PERMISSIONS } from '../auth/roles.enum';

export const GRANTABLE = [...PERMISSIONS, ALL_PERMISSIONS] as const;

const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

// `all` already covers every area, so a list with it is just ['all'].
// Areas are kept in a fixed order; unknown values stay, for the validator
// to reject.
const Permissions = () =>
  Transform(({ value }) => {
    if (!Array.isArray(value)) return value;
    if (value.includes(ALL_PERMISSIONS)) return [ALL_PERMISSIONS];
    const order = (item: unknown) => {
      const index = GRANTABLE.indexOf(item as never);
      return index < 0 ? GRANTABLE.length : index;
    };
    return [...new Set(value)].sort((a, b) => order(a) - order(b));
  });

export class SetPermissionsDto {
  @Permissions()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(GRANTABLE.length)
  @IsIn(GRANTABLE, { each: true })
  permissions: string[];
}

export class CreateStaffDto extends SetPermissionsDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(200)
  email: string;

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
}
