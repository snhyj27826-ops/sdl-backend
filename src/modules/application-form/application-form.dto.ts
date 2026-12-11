import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MUNICIPALITY_CODES } from '../../common/municipalities/municipalities';

export class SignatureDto {
  @IsIn(['image', 'drawn'])
  type: 'image' | 'drawn';

  @IsString()
  @IsNotEmpty()
  dataUrl: string;
}

export class CreateApplicationDto {
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsOptional()
  @IsString()
  fathersName?: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  // Cyrillic spelling confirmed (or corrected) by the applicant. Optional:
  // when missing it is derived from the typed name.
  @IsOptional()
  @IsString()
  firstNameCyrillic?: string;

  @IsOptional()
  @IsString()
  fathersNameCyrillic?: string;

  @IsOptional()
  @IsString()
  lastNameCyrillic?: string;

  @IsOptional()
  @Matches(/^[0-9]{13}$/)
  embg?: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsString()
  @IsNotEmpty()
  municipality: string;

  // From the website's municipality dropdown. Optional so a page loaded
  // before the dropdown existed can still send its form.
  @IsOptional()
  @IsIn(MUNICIPALITY_CODES)
  municipalityCode?: string;

  @IsString()
  @IsNotEmpty()
  phoneNumber: string;

  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  education: string;

  @IsString()
  @IsNotEmpty()
  profession: string;

  @IsOptional()
  @IsString()
  employer?: string;

  @IsOptional()
  @IsString()
  workPosition?: string;

  @IsString()
  @IsNotEmpty()
  employerCompanyName: string;

  @IsOptional()
  @IsString()
  idCardNumber?: string;

  @IsOptional()
  @IsString()
  nameDay?: string;

  // Cyrillic versions of the fields above, confirmed (or corrected) by the
  // applicant. Optional: when missing they are derived from the typed values.

  @IsOptional()
  @IsString()
  addressCyrillic?: string;

  @IsOptional()
  @IsString()
  municipalityCyrillic?: string;

  @IsOptional()
  @IsString()
  educationCyrillic?: string;

  @IsOptional()
  @IsString()
  professionCyrillic?: string;

  @IsOptional()
  @IsString()
  employerCyrillic?: string;

  @IsOptional()
  @IsString()
  workPositionCyrillic?: string;

  @IsOptional()
  @IsString()
  employerCompanyNameCyrillic?: string;

  @IsOptional()
  @IsString()
  nameDayCyrillic?: string;

  @ValidateNested()
  @Type(() => SignatureDto)
  handwrittenSignature: SignatureDto;

  @IsBoolean()
  consent: boolean;
}

export class PartyRulesPreviewDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  fathersName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  // Cyrillic spelling confirmed (or corrected) by the applicant. Optional:
  // when missing it is derived from the typed name.
  @IsOptional()
  @IsString()
  firstNameCyrillic?: string;

  @IsOptional()
  @IsString()
  fathersNameCyrillic?: string;

  @IsOptional()
  @IsString()
  lastNameCyrillic?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SignatureDto)
  handwrittenSignature?: SignatureDto;
}
