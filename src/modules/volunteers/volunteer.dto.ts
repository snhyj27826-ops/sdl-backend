import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { LOCALES } from '../../common/localization/localization';
import {
  VOLUNTEER_INTERESTS,
  VOLUNTEER_STATUSES,
  type VolunteerInterest,
  type VolunteerStatus,
} from './volunteer.schema';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// The public form on the website.
export class CreateVolunteerDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  municipality: string;

  // Digits, spaces and + ( ) / - only.
  @Transform(trim)
  @IsString()
  @Matches(/^\+?[0-9][0-9 ()/-]{5,38}$/)
  phone: string;

  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsArray()
  @ArrayMaxSize(VOLUNTEER_INTERESTS.length)
  @ArrayUnique()
  @IsIn(VOLUNTEER_INTERESTS, { each: true })
  interests: VolunteerInterest[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  message?: string;

  @IsOptional()
  @IsIn(LOCALES)
  locale?: string;

  @Equals(true)
  consent: boolean;
}

// sdl-admin: follow-up on a sign-up.
export class UpdateVolunteerDto {
  @IsOptional()
  @IsIn(VOLUNTEER_STATUSES)
  status?: VolunteerStatus;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  note?: string;
}
