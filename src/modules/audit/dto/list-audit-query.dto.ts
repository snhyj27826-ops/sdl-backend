import { Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { AUDIT_AREAS, AuditArea } from '../audit.schema';

export class ListAuditQueryDto {
  @IsOptional()
  @IsIn(AUDIT_AREAS)
  area?: AuditArea;

  @IsOptional()
  @IsEmail()
  actor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 50;
}
