import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AccessEntry } from './access.schema';
import { ListAccessQueryDto } from './dto/list-access-query.dto';

export type NewAccessEntry = Omit<AccessEntry, 'at'>;

@Injectable()
export class AccessLogService {
  private readonly logger = new Logger(AccessLogService.name);

  constructor(
    @InjectModel(AccessEntry.name) private readonly entries: Model<AccessEntry>,
  ) {}

  // Never fails the request it describes: a write error is only logged.
  async record(entry: NewAccessEntry): Promise<void> {
    try {
      await this.entries.create({ ...entry, at: new Date() });
    } catch (error) {
      this.logger.error(
        `Could not write access entry ${entry.action}`,
        (error as Error).stack,
      );
    }
  }

  async list({ actor, member, page = 1, pageSize = 50 }: ListAccessQueryDto) {
    const filter: Record<string, unknown> = {};
    if (actor) {
      filter.actorEmail = actor;
    }
    if (member) {
      filter.members = member;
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
