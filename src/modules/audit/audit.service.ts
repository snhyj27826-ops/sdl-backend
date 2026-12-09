import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditEntry } from './audit.schema';
import { ListAuditQueryDto } from './dto/list-audit-query.dto';
import { SignInAlertsService } from './sign-in-alerts.service';

export type NewAuditEntry = Omit<AuditEntry, 'at'>;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(AuditEntry.name) private readonly entries: Model<AuditEntry>,
    @Optional() private readonly alerts?: SignInAlertsService,
  ) {}

  // Never fails the change it describes: a write error is only logged.
  async record(entry: NewAuditEntry): Promise<void> {
    try {
      await this.entries.create({ ...entry, at: new Date() });
    } catch (error) {
      this.logger.error(
        `Could not write audit entry ${entry.area}/${entry.action}`,
        (error as Error).stack,
      );
    }
    if (entry.area === 'sign-in' && this.alerts) {
      // Not awaited: sending mail must not slow down or fail the sign-in.
      this.lastAlert = this.alerts.onSignInEvent(entry);
    }
  }

  // The alert started by the last sign-in event, for tests.
  lastAlert: Promise<void> = Promise.resolve();

  async list({ area, actor, page = 1, pageSize = 50 }: ListAuditQueryDto) {
    const filter: Record<string, unknown> = {};
    if (area) {
      filter.area = area;
    }
    if (actor) {
      filter.actorEmail = actor;
    }
    const [items, total] = await Promise.all([
      this.entries
        .find(filter)
        .sort({ at: -1, _id: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean()
        .exec(),
      this.entries.countDocuments(filter).exec(),
    ]);
    return { items, total, page, pageSize };
  }

  // Everyone who appears in the log, for the filter.
  async actors(): Promise<string[]> {
    const emails = await this.entries.distinct('actorEmail').exec();
    return emails.filter(Boolean).sort();
  }
}
