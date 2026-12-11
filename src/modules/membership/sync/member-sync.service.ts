import {
  findMunicipality,
  matchMunicipality,
} from '../../../common/municipalities/municipalities';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ApplicationForm } from '../../application-form/application-form.schema';
import { resolveCyrillicFields } from '../../application-form/cyrillic-fields';
import { MemberFields, MembersService } from '../members/members.service';

export interface SyncResult {
  imported: number;
  failed: number;
  finishedAt: Date;
}

const DEFAULT_SYNC_HOUR = 3;

// Once a day, turns website applications that are not yet members into
// members. Each application is imported once; editing a member afterwards is
// never overwritten, because applications already linked are skipped.
@Injectable()
export class MemberSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MemberSyncService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<SyncResult>;
  private lastResult?: SyncResult;

  constructor(
    @InjectModel(ApplicationForm.name)
    private readonly applicationModel: Model<ApplicationForm>,
    private readonly membersService: MembersService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('MEMBER_SYNC_DISABLED') === 'true') {
      this.logger.log('Daily member sync is disabled');
      return;
    }
    this.scheduleNext();
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
  }

  status() {
    return { running: !!this.running, lastRun: this.lastResult ?? null };
  }

  // Runs now. A run already in progress is shared instead of started twice.
  sync(): Promise<SyncResult> {
    if (!this.running) {
      this.running = this.importNewApplications().finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  // Milliseconds from `now` until the next run at the configured hour
  // (server local time).
  msUntilNextRun(now = new Date()): number {
    const hour = Number(
      this.config.get<string>('MEMBER_SYNC_HOUR') ?? DEFAULT_SYNC_HOUR,
    );
    const next = new Date(now);
    next.setHours(
      Number.isInteger(hour) && hour >= 0 && hour < 24
        ? hour
        : DEFAULT_SYNC_HOUR,
      0,
      0,
      0,
    );
    if (next <= now) {
      next.setDate(next.getDate() + 1);
    }
    return next.getTime() - now.getTime();
  }

  private scheduleNext(): void {
    const delay = this.msUntilNextRun();
    this.timer = setTimeout(() => {
      this.sync()
        .catch((error) => this.logger.error('Member sync failed', error))
        .finally(() => this.scheduleNext());
    }, delay);
    this.timer.unref();
  }

  private async importNewApplications(): Promise<SyncResult> {
    const linked = await this.membersService.linkedApplicationIds();
    const applications = await this.applicationModel
      .find({ _id: { $nin: linked } })
      .sort({ createdAt: 1 })
      .lean()
      .exec();

    let imported = 0;
    let failed = 0;
    for (const application of applications) {
      try {
        await this.membersService.create(
          applicationToMemberFields(application),
          {
            type: 'website',
            applicationId: application._id,
            addedAt: new Date(),
          },
          application.createdAt,
        );
        imported++;
      } catch (error) {
        failed++;
        this.logger.error(
          `Could not import application ${application._id}`,
          error as Error,
        );
      }
    }

    this.lastResult = { imported, failed, finishedAt: new Date() };
    if (imported || failed) {
      this.logger.log(`Member sync: ${imported} imported, ${failed} failed`);
    }
    return this.lastResult;
  }
}

// Members hold the Cyrillic spelling, the same one printed on the
// application PDF.
export function applicationToMemberFields(
  application: ApplicationForm,
): MemberFields {
  const cyrillic = resolveCyrillicFields(application);
  return {
    firstName: cyrillic.firstNameCyrillic,
    fathersName: cyrillic.fathersNameCyrillic,
    lastName: cyrillic.lastNameCyrillic,
    embg: application.embg,
    idCardNumber: application.idCardNumber,
    address: cyrillic.addressCyrillic,
    municipality: cyrillic.municipalityCyrillic,
    // Applications sent before the dropdown have only the typed text.
    municipalityCode:
      findMunicipality(application.municipalityCode)?.code ??
      matchMunicipality(cyrillic.municipalityCyrillic)?.code ??
      matchMunicipality(application.municipality)?.code,
    phoneNumber: application.phoneNumber,
    email: application.email,
    education: cyrillic.educationCyrillic,
    profession: cyrillic.professionCyrillic,
    employer: cyrillic.employerCyrillic,
    workPosition: cyrillic.workPositionCyrillic,
    employerCompanyName: cyrillic.employerCompanyNameCyrillic,
    nameDay: cyrillic.nameDayCyrillic,
  };
}
