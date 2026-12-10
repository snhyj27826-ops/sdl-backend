import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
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
    await this.volunteers.create({
      fullName: dto.fullName,
      municipality: dto.municipality,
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

  findAll() {
    return this.volunteers.find().sort({ createdAt: -1 }).lean().exec();
  }

  async update(id: string, dto: UpdateVolunteerDto) {
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (dto.status !== undefined) set.status = dto.status;
    if (dto.note !== undefined) {
      if (dto.note) set.note = dto.note;
      else unset.note = 1;
    }
    const updated = isValidObjectId(id)
      ? await this.volunteers
          .findByIdAndUpdate(
            id,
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

  async remove(id: string): Promise<{ deleted: true }> {
    const result = isValidObjectId(id)
      ? await this.volunteers.deleteOne({ _id: id }).exec()
      : { deletedCount: 0 };
    if (!result.deletedCount)
      throw new NotFoundException('Volunteer not found.');
    return { deleted: true };
  }
}
