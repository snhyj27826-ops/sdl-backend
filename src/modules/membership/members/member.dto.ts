import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEmail,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MUNICIPALITY_CODES } from '../../../common/municipalities/municipalities';
import { MemberSourceType } from './member.schema';

// Surrounding whitespace is dropped before validation.
const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

// Optional text: empty strings are allowed and mean "clear the field".
const OptionalText = () => (target: object, key: string) => {
  Trim()(target, key);
  IsOptional()(target, key);
  IsString()(target, key);
  MaxLength(500)(target, key);
};

// The person's details, as an admin enters or corrects them.
export class MemberFieldsDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @OptionalText()
  fathersName?: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @Trim()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @Matches(/^[0-9]{13}$/, { message: 'embg must be exactly 13 digits' })
  embg?: string;

  @OptionalText() idCardNumber?: string;
  @OptionalText() address?: string;

  // From the fixed list; required for every new member.
  @IsIn(MUNICIPALITY_CODES)
  municipalityCode: string;

  @OptionalText() phoneNumber?: string;

  @Trim()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsEmail()
  email?: string;

  @OptionalText() education?: string;
  @OptionalText() profession?: string;
  @OptionalText() employer?: string;
  @OptionalText() workPosition?: string;
  @OptionalText() employerCompanyName?: string;
  @OptionalText() nameDay?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  // Defaults to today when left out.
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  memberSince?: Date;
}

export class UpdateMemberDto {
  @Trim()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName?: string;
  @OptionalText() fathersName?: string;
  @Trim()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName?: string;

  @Trim()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @Matches(/^[0-9]{13}$/, { message: 'embg must be exactly 13 digits' })
  embg?: string;

  @OptionalText() idCardNumber?: string;
  @OptionalText() address?: string;

  // Only staff who see every municipality may change it.
  @IsOptional() @IsIn(MUNICIPALITY_CODES) municipalityCode?: string;

  @OptionalText() phoneNumber?: string;

  @Trim()
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsEmail()
  email?: string;

  @OptionalText() education?: string;
  @OptionalText() profession?: string;
  @OptionalText() employer?: string;
  @OptionalText() workPosition?: string;
  @OptionalText() employerCompanyName?: string;
  @OptionalText() nameDay?: string;

  @IsOptional() @IsString() @MaxLength(2000) notes?: string;

  @IsOptional() @IsIn(['active', 'inactive']) status?: 'active' | 'inactive';

  @IsOptional() @Type(() => Date) @IsDate() memberSince?: Date;
}

export class ListMembersQueryDto {
  // Matches name, member number, email, phone or EMBG. Latin input is also
  // tried in Cyrillic.
  @IsOptional() @IsString() @MaxLength(100) search?: string;

  @IsOptional() @IsIn(['active', 'inactive']) status?: 'active' | 'inactive';

  @IsOptional()
  @IsIn(['website', 'paper', 'manual'])
  source?: MemberSourceType;

  // A municipality code, or `none` for members without one yet.
  @IsOptional()
  @IsIn([...MUNICIPALITY_CODES, 'none'])
  municipality?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class MergeMembersDto {
  // The member that is kept. The one in the URL is merged into it and removed.
  @IsMongoId()
  intoId: string;
}
