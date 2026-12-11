import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { QueryFilter, Model, Types } from 'mongoose';
import {
  containsLatin,
  transliterateMacedonian,
} from '../../../common/transliteration/macedonian-transliteration';
import { findMunicipality } from '../../../common/municipalities/municipalities';
import {
  EVERY_MUNICIPALITY,
  inScope,
  MunicipalityScope,
  scopeFilter,
} from '../../auth/municipality-scope';
import { Counter } from './counter.schema';
import {
  ListMembersQueryDto,
  MemberFieldsDto,
  UpdateMemberDto,
} from './member.dto';
import {
  buildMatchKeys,
  matchKeysFilter,
  matchReasons,
} from './member-matching';
import {
  Member,
  MemberDocument,
  MemberSource,
  MemberStatus,
} from './member.schema';

// How many people applied in one month (`YYYY-MM`), by their current status.
export interface MonthlyJoins {
  month: string;
  active: number;
  inactive: number;
}

// Person fields an admin can see and edit. Everything else on a member is
// managed by the system. `municipality` follows `municipalityCode`.
export const MEMBER_FIELDS = [
  'firstName',
  'fathersName',
  'lastName',
  'embg',
  'idCardNumber',
  'address',
  'municipality',
  'municipalityCode',
  'phoneNumber',
  'email',
  'education',
  'profession',
  'employer',
  'workPosition',
  'employerCompanyName',
  'nameDay',
  'notes',
] as const;

export type MemberFields = Partial<
  Record<(typeof MEMBER_FIELDS)[number], string>
>;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable()
export class MembersService {
  constructor(
    @InjectModel(Member.name) private readonly memberModel: Model<Member>,
    @InjectModel(Counter.name) private readonly counterModel: Model<Counter>,
  ) {}

  // Creates a member, gives it the next member number and flags any
  // existing members that look like the same person.
  async create(
    fields: MemberFields,
    source: MemberSource,
    memberSince: Date = new Date(),
  ): Promise<MemberDocument> {
    const clean = this.cleanFields(fields);
    const match = buildMatchKeys(clean);
    const memberNumber = await this.nextMemberNumber();

    const member = await this.memberModel.create({
      ...clean,
      memberNumber,
      memberSince,
      status: 'active',
      sources: [source],
      match,
    });

    await this.flagDuplicates(member);
    return member;
  }

  async createManual(
    dto: MemberFieldsDto,
    adminEmail: string,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ) {
    const { memberSince, ...fields } = dto;
    if (!inScope(scope, fields.municipalityCode)) {
      throw new ForbiddenException({
        reason: 'municipality-scope',
        message: 'You can add members only in your municipalities.',
      });
    }
    return this.create(
      fields,
      { type: 'manual', addedAt: new Date(), addedBy: adminEmail },
      memberSince,
    );
  }

  async list(
    query: ListMembersQueryDto,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const filter: QueryFilter<Member> = { ...this.scoped(scope) };
    if (query.municipality === 'none') {
      filter.$and = [{ municipalityCode: { $exists: false } }];
    } else if (query.municipality) {
      filter.$and = [{ municipalityCode: query.municipality }];
    }

    if (query.status) {
      filter.status = query.status;
    }
    if (query.source) {
      filter['sources.type'] = query.source;
    }
    const search = query.search?.trim();
    if (search) {
      filter.$or = this.searchConditions(search);
    }

    const [items, total] = await Promise.all([
      this.memberModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean()
        .exec(),
      this.memberModel.countDocuments(filter).exec(),
    ]);

    // Possible duplicates can be in other municipalities.
    return {
      items: scope.all
        ? items
        : items.map((item) => ({ ...item, duplicateCandidates: [] })),
      total,
      page,
      pageSize,
    };
  }

  // A member outside the scope is "not found", so its existence is not
  // revealed. Possible duplicates can be in other municipalities, so only
  // staff who see every municipality get them.
  async findById(id: string, scope: MunicipalityScope = EVERY_MUNICIPALITY) {
    const query = this.memberModel.findOne({
      _id: this.toObjectId(id),
      ...this.scoped(scope),
    });
    if (scope.all) {
      query.populate(
        'duplicateCandidates.member',
        'memberNumber firstName lastName municipality email phoneNumber embg',
      );
    }
    const member = await query.lean().exec();
    if (!member) {
      throw new NotFoundException('Member not found');
    }
    return scope.all ? member : { ...member, duplicateCandidates: [] };
  }

  async update(
    id: string,
    dto: UpdateMemberDto,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ) {
    const member = await this.getDocument(id, scope);
    const { status, memberSince, ...fields } = dto;
    if (
      !scope.all &&
      fields.municipalityCode !== undefined &&
      fields.municipalityCode !== member.municipalityCode
    ) {
      throw new ForbiddenException({
        reason: 'municipality-change',
        message:
          "Only staff who see every municipality can change a member's municipality.",
      });
    }

    member.set(this.cleanFields(fields));
    if (status) {
      member.status = status;
    }
    if (memberSince) {
      member.memberSince = memberSince;
    }
    member.match = buildMatchKeys(member);
    await member.save();
    const saved = member.toObject();
    return scope.all ? saved : { ...saved, duplicateCandidates: [] };
  }

  // Members with possible duplicates still waiting for a decision.
  async listDuplicates() {
    return this.memberModel
      .find({ 'duplicateCandidates.0': { $exists: true } })
      .sort({ createdAt: -1 })
      .populate('duplicateCandidates.member')
      .lean()
      .exec();
  }

  // Marks two members as different people.
  async dismissDuplicate(id: string, otherId: string) {
    const a = this.toObjectId(id);
    const b = this.toObjectId(otherId);
    await Promise.all([
      this.memberModel.updateOne(
        { _id: a },
        {
          $pull: { duplicateCandidates: { member: b } },
          $addToSet: { notDuplicateOf: b },
        },
      ),
      this.memberModel.updateOne(
        { _id: b },
        {
          $pull: { duplicateCandidates: { member: a } },
          $addToSet: { notDuplicateOf: a },
        },
      ),
    ]);
    return this.findById(id);
  }

  // Merges `id` into `intoId`: the kept member gets the other's sources and
  // any fields it is missing, and the other record is deleted. Fields both
  // have keep the kept member's value.
  async merge(id: string, intoId: string) {
    if (id === intoId) {
      throw new BadRequestException('A member cannot be merged into itself');
    }
    const [source, target] = await Promise.all([
      this.getDocument(id),
      this.getDocument(intoId),
    ]);

    for (const field of MEMBER_FIELDS) {
      if (!target.get(field) && source.get(field)) {
        target.set(field, source.get(field));
      }
    }
    if (source.memberSince < target.memberSince) {
      target.memberSince = source.memberSince;
    }

    const notes = [target.notes, source.notes].filter(Boolean);
    target.notes = notes.length ? notes.join('\n\n') : undefined;
    target.notDuplicateOf = this.uniqueIds([
      ...target.notDuplicateOf,
      ...source.notDuplicateOf,
    ]).filter((other) => !other.equals(source._id));
    target.duplicateCandidates = target.duplicateCandidates.filter(
      (candidate) => !candidate.member.equals(source._id),
    );
    target.match = buildMatchKeys(target);

    // The unique index on the sources rejects two members holding the same
    // application, so the source gives them up before the target takes them.
    // If saving the target fails, the source gets them back.
    const sources = source.toObject().sources;
    await this.memberModel.updateOne(
      { _id: source._id },
      { $set: { sources: [] } },
    );
    target.sources = [...target.sources, ...sources];
    try {
      await target.save();
    } catch (error) {
      await this.memberModel.updateOne(
        { _id: source._id },
        { $set: { sources } },
      );
      throw error;
    }
    await source.deleteOne();

    await this.memberModel.updateMany(
      { 'duplicateCandidates.member': source._id },
      { $pull: { duplicateCandidates: { member: source._id } } },
    );
    await this.memberModel.updateMany(
      { notDuplicateOf: source._id },
      { $pull: { notDuplicateOf: source._id } },
    );

    return this.findById(intoId);
  }

  // Counts within the scope. Duplicates are for staff who see every
  // municipality, so others get 0.
  async stats(scope: MunicipalityScope = EVERY_MUNICIPALITY) {
    const scoped = this.scoped(scope);
    const [total, active, duplicates, bySource] = await Promise.all([
      this.memberModel.countDocuments(scoped).exec(),
      this.memberModel.countDocuments({ ...scoped, status: 'active' }).exec(),
      scope.all
        ? this.memberModel
            .countDocuments({ 'duplicateCandidates.0': { $exists: true } })
            .exec()
        : 0,
      this.memberModel
        .aggregate<{
          _id: string;
          count: number;
        }>([
          { $match: scoped },
          { $unwind: '$sources' },
          { $group: { _id: '$sources.type', count: { $sum: 1 } } },
        ])
        .exec(),
    ]);
    return {
      total,
      active,
      withPossibleDuplicates: duplicates,
      sources: Object.fromEntries(bySource.map((s) => [s._id, s.count])),
    };
  }

  // New members per month by the date they applied, split by status. Counts
  // only: no member data leaves this aggregation. Months are Skopje time so
  // a form dated the 1st at midnight is not counted in the month before.
  async monthlyJoins(
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ): Promise<MonthlyJoins[]> {
    const rows = await this.memberModel
      .aggregate<{
        _id: { month: string; status: MemberStatus };
        count: number;
      }>([
        { $match: this.scoped(scope) },
        {
          $group: {
            _id: {
              month: {
                $dateToString: {
                  date: '$memberSince',
                  format: '%Y-%m',
                  timezone: 'Europe/Skopje',
                },
              },
              status: '$status',
            },
            count: { $sum: 1 },
          },
        },
      ])
      .exec();
    const byMonth = new Map<string, MonthlyJoins>();
    for (const { _id, count } of rows) {
      const entry = byMonth.get(_id.month) ?? {
        month: _id.month,
        active: 0,
        inactive: 0,
      };
      entry[_id.status] = count;
      byMonth.set(_id.month, entry);
    }
    return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  }

  // Whether a member matching `filter` is inside the scope. For files that
  // belong to a member (website PDFs, paper scans).
  async anyInScope(filter: QueryFilter<Member>, scope: MunicipalityScope) {
    return !!(await this.memberModel
      .exists({ ...filter, ...this.scoped(scope) })
      .exec());
  }

  // Ids of every application already turned into a member.
  async linkedApplicationIds(): Promise<Types.ObjectId[]> {
    return this.memberModel.distinct('sources.applicationId').exec();
  }

  private async flagDuplicates(member: MemberDocument) {
    const filter = matchKeysFilter(member.match);
    if (!filter) {
      return;
    }
    const others = await this.memberModel
      .find({
        ...filter,
        _id: { $ne: member._id, $nin: member.notDuplicateOf },
      })
      .select('_id match')
      .lean()
      .exec();
    if (!others.length) {
      return;
    }

    const candidates = others.map((other) => ({
      member: other._id,
      reasons: matchReasons(member.match, other.match),
    }));
    await this.memberModel.updateOne(
      { _id: member._id },
      { $set: { duplicateCandidates: candidates } },
    );
    // Flag both sides, so the pair shows up whichever one an admin opens.
    await Promise.all(
      candidates.map((candidate) =>
        this.memberModel.updateOne(
          {
            _id: candidate.member,
            'duplicateCandidates.member': { $ne: member._id },
          },
          {
            $push: {
              duplicateCandidates: {
                member: member._id,
                reasons: candidate.reasons,
              },
            },
          },
        ),
      ),
    );
    member.duplicateCandidates = candidates;
  }

  private searchConditions(search: string): QueryFilter<Member>[] {
    const terms = [search];
    if (containsLatin(search)) {
      const cyrillic = transliterateMacedonian(search, { fieldType: 'text' });
      if (cyrillic && cyrillic !== search) {
        terms.push(cyrillic);
      }
    }

    const conditions: QueryFilter<Member>[] = [];
    for (const term of terms) {
      const regex = new RegExp(escapeRegex(term), 'i');
      conditions.push(
        { firstName: regex },
        { lastName: regex },
        { memberNumber: regex },
        { email: regex },
        { municipality: regex },
      );
      // "Ана Петрова" matches first + last name together.
      const [first, ...rest] = term.split(/\s+/);
      if (rest.length) {
        conditions.push({
          firstName: new RegExp(escapeRegex(first), 'i'),
          lastName: new RegExp(escapeRegex(rest.join(' ')), 'i'),
        });
      }
    }

    const digits = search.replace(/\D/g, '');
    if (digits.length >= 6) {
      conditions.push(
        { embg: new RegExp(escapeRegex(digits)) },
        { 'match.phone': new RegExp(escapeRegex(digits.replace(/^389/, ''))) },
      );
    }
    return conditions;
  }

  private scoped(scope: MunicipalityScope): QueryFilter<Member> {
    return scopeFilter(scope) as QueryFilter<Member>;
  }

  private cleanFields(fields: MemberFields): MemberFields {
    const result: MemberFields = {};
    for (const field of MEMBER_FIELDS) {
      const value = fields[field];
      if (value === undefined || value === null) {
        continue;
      }
      // Empty strings become undefined so cleared fields are removed.
      result[field] = String(value).trim() || undefined;
    }
    if (result.email) {
      result.email = result.email.toLowerCase();
    }
    // The name always comes from the list, in Macedonian.
    const municipality = findMunicipality(result.municipalityCode);
    if (municipality) {
      result.municipality = municipality.mk;
    } else {
      delete result.municipalityCode;
    }
    return result;
  }

  private async nextMemberNumber(): Promise<string> {
    const counter = await this.counterModel
      .findOneAndUpdate(
        { _id: 'memberNumber' },
        { $inc: { seq: 1 } },
        { upsert: true, new: true },
      )
      .lean()
      .exec();
    return `SDL-${String(counter.seq).padStart(6, '0')}`;
  }

  private async getDocument(
    id: string,
    scope: MunicipalityScope = EVERY_MUNICIPALITY,
  ): Promise<MemberDocument> {
    const member = await this.memberModel
      .findOne({ _id: this.toObjectId(id), ...this.scoped(scope) })
      .exec();
    if (!member) {
      throw new NotFoundException('Member not found');
    }
    return member;
  }

  private toObjectId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Member not found');
    }
    return new Types.ObjectId(id);
  }

  private uniqueIds(ids: Types.ObjectId[]): Types.ObjectId[] {
    const seen = new Set<string>();
    return ids.filter((id) => {
      const key = id.toString();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }
}
