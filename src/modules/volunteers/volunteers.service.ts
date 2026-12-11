import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  findMunicipality,
  matchMunicipality,
} from '../../common/municipalities/municipalities';
import {
  EVERY_MUNICIPALITY,
  MunicipalityScope,
  scopeFilter,
} from '../auth/municipality-scope';
import { EmailService } from '../email/email.service';
import { CreateVolunteerDto, UpdateVolunteerDto } from './volunteer.dto';
import { Volunteer } from './volunteer.schema';

const DEFAULT_ADMIN_URL = 'https://admin.sdl.org.mk';

@Injectable()
export class VolunteersService {
  private readonly logger = new Logger(VolunteersService.name);

  constructor(
    @InjectModel(Volunteer.name) private readonly volunteers: Model<Volunteer>,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  // Saves the sign-up, then tells the party office. The email carries no
  // personal data, only a link to sdl-admin, and a failed email does not
  // lose the sign-up.
  async create(dto: CreateVolunteerDto): Promise<{ received: true }> {
    const municipality =
      findMunicipality(dto.municipalityCode) ??
      matchMunicipality(dto.municipality);
    await this.volunteers.create({
      fullName: dto.fullName,
      municipality: municipality?.mk ?? dto.municipality,
      municipalityCode: municipality?.code,
      phone: dto.phone,
      email: dto.email,
      interests: dto.interests,
      message: dto.message || undefined,
      locale: dto.locale,
      consentAt: new Date(),
    });
    const adminUrl = this.config.get<string>('ADMIN_URL') ?? DEFAULT_ADMIN_URL;
    this.email
      .sendVolunteerNotice(`${adminUrl.replace(/\/$/, '')}/volunteers`)
      .catch((error: unknown) =>
        this.logger.error(
          `Volunteer notice email failed: ${error instanceof Error ? error.message : error}`,
        ),
      );
    return { received: true };
  }

  // Only the sign-ups in the staff member's municipalities.
  findAll(scope: MunicipalityScope = EVERY_MUNICIPALITY) {
    return this.volunteers
      .find(scopeFilter(scope))
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  async update(
    id: string,
    dto: UpdateVolunteerDto,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ) {
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (dto.status !== undefined) set.status = dto.status;
    if (dto.municipalityCode !== undefined) {
      if (!scope.all) {
        throw new ForbiddenException({
          reason: 'municipality-change',
          message:
            'Only staff who see every municipality can change the municipality.',
        });
      }
      set.municipalityCode = dto.municipalityCode;
      set.municipality = findMunicipality(dto.municipalityCode)!.mk;
    }
    if (dto.note !== undefined) {
      if (dto.note) set.note = dto.note;
      else unset.note = 1;
    }
    const updated = isValidObjectId(id)
      ? await this.volunteers
          .findOneAndUpdate(
            { _id: id, ...scopeFilter(scope) },
            {
              $set: set,
              ...(Object.keys(unset).length ? { $unset: unset } : {}),
            },
            { returnDocument: 'after', runValidators: true },
          )
          .lean()
          .exec()
      : null;
    if (!updated) throw new NotFoundException('Volunteer not found.');
    return updated;
  }

  async remove(
    id: string,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ): Promise<{ deleted: true }> {
    const result = isValidObjectId(id)
      ? await this.volunteers
          .deleteOne({ _id: id, ...scopeFilter(scope) })
          .exec()
      : { deletedCount: 0 };
    if (!result.deletedCount)
      throw new NotFoundException('Volunteer not found.');
    return { deleted: true };
  }
}
